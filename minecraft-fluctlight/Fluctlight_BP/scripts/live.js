// =====================================================================
//  Связь мира душ с настоящим Minecraft: создание мира из блоков,
//  отображение душ и существ, перенос построек, прыжок во времени.
// =====================================================================
import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";
import { Z, T, W, H, D, I, XYZ, inside, get, set, fromReal, TO_REAL, rebuildTop, makeCommands, makeSyllables, surfaceY, standable, DAY, setSize, CMD_DEFS, NSYM, growTree } from "./grid.js";
import { M, Soul, hooks, chronicle, look, archive } from "./soul.js";
import { worldStep } from "./sim.js";
import * as Store from "./store.js";

export const SOUL = "fl:fluctlight", BEAST = "fl:beast", SHADE = "fl:shade";
export const RT = { init: null, jump: null, acc: 0, tick: 0, ents: new Map(), cres: new Map(), lastSave: 0 };
const dim = () => world.getDimension("overworld");
export const dimension = dim;
const RATE = { 0: 0, 1: 0.1, 5: 0.5, 20: 2, 100: 10 };
const MAX_EMB = 40, MAX_CRE = 16;

export const toGrid = (l) => ({ x: Math.floor(l.x) - Z.origin.x, y: Math.floor(l.y) - Z.origin.y, z: Math.floor(l.z) - Z.origin.z });
export const toWorld = (x, y, z) => ({ x: Z.origin.x + x + 0.5, y: Z.origin.y + y, z: Z.origin.z + z + 0.5 });
const YAW = [180, -90, 0, 90];

// ---------------------------------------------------------------------
//  Создание мира душ из настоящих блоков
// ---------------------------------------------------------------------
export function startInit(loc, { keepSouls = false, size = 64 } = {}) {
  if (RT.init) return false;
  let gy = Math.floor(loc.y);
  try { const b = dim().getTopmostBlock({ x: Math.floor(loc.x), z: Math.floor(loc.z) }); if (b) gy = b.y; } catch { }
  const origin = { x: Math.floor(loc.x) - (size >> 1), y: gy - 9, z: Math.floor(loc.z) - (size >> 1) };
  RT.init = { origin, x: 0, w: size, d: size, cells: new Uint8Array(size * H * size), keepSouls };
  world.sendMessage("§bМир душ создаётся... Не уходи далеко, пока он не будет готов.");
  return true;
}
// Расширение мира: старая часть сохраняется, новые края читаются из настоящих блоков
const SIZES = [[20, 96], [40, 128]];
export function maybeExpand() {
  if (RT.init || RT.jump || !Z.ready) return;
  const target = SIZES.filter(([pop]) => M.souls.size >= pop).map(([, w]) => w).pop();
  if (!target || target <= W) return;
  const off = (target - W) >> 1;
  const origin = { x: Z.origin.x - off, y: Z.origin.y, z: Z.origin.z - off };
  RT.init = { origin, x: 0, w: target, d: target, cells: new Uint8Array(target * H * target), expand: { off, oldW: W, oldD: D, cells: Z.cells } };
  world.sendMessage(`§bЛюдей стало больше — мир душ расширяется до ${target}×${target}...`);
}
function initTick() {
  const it = RT.init, d = dim(), t0 = Date.now(), ex = it.expand;
  const idx = (x, y, z) => (y * it.d + z) * it.w + x;
  while (it.x < it.w && Date.now() - t0 < 30) {
    for (let z = 0; z < it.d; z++) for (let y = 0; y < H; y++) {
      if (ex) {
        const ox = it.x - ex.off, oz = z - ex.off;
        if (ox >= 0 && ox < ex.oldW && oz >= 0 && oz < ex.oldD) { it.cells[idx(it.x, y, z)] = ex.cells[(y * ex.oldD + oz) * ex.oldW + ox]; continue; }
      }
      let id;
      try { id = d.getBlock({ x: it.origin.x + it.x, y: it.origin.y + y, z: it.origin.z + z })?.typeId; } catch { }
      it.cells[idx(it.x, y, z)] = id ? fromReal(id) : T.FIXED;
    }
    it.x++;
  }
  for (const p of world.getAllPlayers()) p.onScreenDisplay.setActionBar(`§b${ex ? "Расширение" : "Создание"} мира душ: ${Math.floor(it.x / it.w * 100)}%`);
  if (it.x < it.w) return;
  if (ex) return finishExpand(it);
  // готово
  setSize(it.w, it.d);
  Z.origin = it.origin; Z.cells = it.cells;
  Z.crops = new Map(); Z.bushes = new Map(); Z.saplings = new Map(); Z.torches = new Set(); Z.dirty = new Set(); Z.texts = new Map();
  Z.beasts = []; Z.shades = [];
  rebuildTop();
  for (let i = 0; i < Z.cells.length; i++) {
    const t = Z.cells[i];
    if (t === T.CROP) Z.crops.set(i, 3); else if (t === T.BUSH) Z.bushes.set(i, 0); else if (t === T.SAPLING) Z.saplings.set(i, 300); else if (t === T.TORCH) Z.torches.add(i);
  }
  // дикие ягодные кусты — пища первых людей
  for (let n = 0; n < 1500 && Z.bushes.size < W * D / 25; n++) {
    const x = Math.floor(Math.random() * W), z = Math.floor(Math.random() * D), y = surfaceY(x, z);
    if (y > 0 && y < H - 1 && get(x, y - 1, z) === T.GROUND && get(x, y, z) === T.AIR) set(x, y, z, T.BUSH);
  }
  upgradeLaws();
  if (!M.flags.genesisFrom) M.flags.genesisFrom = M.year;
  // переселение: души оказываются в новом месте
  if (it.keepSouls) {
    for (const s of M.souls.values()) {
      for (let t = 0; t < 30; t++) {
        const x = (W >> 1) + Math.floor(Math.random() * 13) - 6, z = (D >> 1) + Math.floor(Math.random() * 13) - 6, y = surfaceY(x, z);
        if (standable(x, y, z)) { s.x = x; s.y = y; s.z = z; break; }
      }
      s.remember("Темнота... и вдруг — незнакомое место. Где я?");
      s.th = "Где я?.. Всё вокруг чужое.";
      s.visit = [];
    }
    chronicle("Наблюдатель переселил людей в новые земли.", true);
  }
  Z.ready = true; Z.step = Z.step || 0;
  RT.init = null;
  for (const e of RT.ents.values()) try { e.e.remove(); } catch { }
  RT.ents.clear();
  Store.saveAll();
  world.sendMessage(`§aМир душ готов!§f Это участок ${W}×${D} блоков вокруг тебя — край мира для его жителей.`);
}
function finishExpand(it) {
  const { off, oldW, oldD } = it.expand;
  const remap = (i) => { const x = i % oldW, z = Math.floor(i / oldW) % oldD, y = Math.floor(i / (oldW * oldD)); return (y * it.d + (z + off)) * it.w + (x + off); };
  const mapM = (m) => new Map([...m].map(([i, v]) => [remap(i), v]));
  Z.crops = mapM(Z.crops); Z.bushes = mapM(Z.bushes); Z.saplings = mapM(Z.saplings); Z.texts = mapM(Z.texts);
  Z.torches = new Set([...Z.torches].map(remap)); Z.dirty = new Set([...Z.dirty].map(remap));
  setSize(it.w, it.d);
  Z.origin = it.origin; Z.cells = it.cells;
  for (const c of [...M.souls.values(), ...Z.beasts, ...Z.shades]) { c.x += off; c.z += off; }
  for (const s of M.souls.values()) s.visit = [];
  rebuildTop();
  // новые земли тоже покрыты дикими кустами
  for (let n = 0; n < 600 && Z.bushes.size < W * D / 60; n++) {
    const x = Math.floor(Math.random() * W), z = Math.floor(Math.random() * D), y = surfaceY(x, z);
    if (y > 0 && y < H - 1 && get(x, y - 1, z) === T.GROUND && get(x, y, z) === T.AIR) set(x, y, z, T.BUSH);
  }
  RT.init = null;
  chronicle(`Мир раздвинулся: теперь он ${W}×${D}. За краем открылись новые земли.`, true);
  Store.saveAll();
}
// новые законы мира для старых миров: 16 звуков, новые искусства
export function upgradeLaws() {
  if (!M.syl.length) M.syl = makeSyllables();
  if (M.syl.length < NSYM) { const extra = makeSyllables().filter((x) => !M.syl.includes(x)); while (M.syl.length < NSYM && extra.length) M.syl.push(extra.shift()); }
  if (!M.cmds.length) M.cmds = makeCommands();
  const fresh = makeCommands();
  for (const d of CMD_DEFS) if (!M.cmds.find((c) => c.id === d.id)) M.cmds.push(fresh.find((c) => c.id === d.id));
}

// ---------------------------------------------------------------------
//  Перенос изменений в настоящий мир
// ---------------------------------------------------------------------
function writeBack(limit) {
  if (!Z.dirty.size) return;
  const d = dim();
  let n = 0;
  for (const i of Z.dirty) {
    if (n++ >= limit) break;
    const [x, y, z] = XYZ(i);
    const wl = { x: Z.origin.x + x, y: Z.origin.y + y, z: Z.origin.z + z };
    let b;
    try { b = d.getBlock(wl); } catch { }
    if (!b) continue; // чанк не загружен — перенесём позже
    Z.dirty.delete(i);
    const t = Z.cells[i];
    if (t === T.FIXED) continue;
    if (fromReal(b.typeId) === t && t !== T.CROP && t !== T.BUSH) continue;
    try {
      if (t === T.CROP) b.setPermutation(BlockPermutation.resolve("minecraft:wheat", { growth: Math.min(7, Z.crops.get(i) || 0) }));
      else if (t === T.BUSH) b.setPermutation(BlockPermutation.resolve("minecraft:sweet_berry_bush", { growth: Z.bushes.get(i) === 0 ? 3 : 1 }));
      else b.setType(TO_REAL[t] || "minecraft:air");
    } catch { try { b.setType(TO_REAL[t] || "minecraft:air"); } catch { } }
  }
}

// ---------------------------------------------------------------------
//  Отображение душ и существ
// ---------------------------------------------------------------------
function nearestPlayerDist(s, players) {
  let bd = 1e9;
  for (const p of players) { const g = toGrid(p.location); bd = Math.min(bd, Math.abs(g.x - s.x) + Math.abs(g.z - s.z)); }
  return bd;
}
const STAGE_EV = ["fl:to_seed", "fl:to_child", "fl:to_adult", "fl:to_elder"];

function reconcile() {
  const d = dim(), players = world.getAllPlayers();
  // какие души показывать
  const souls = [...M.souls.values()].sort((a, b) => nearestPlayerDist(a, players) - nearestPlayerDist(b, players)).slice(0, MAX_EMB);
  const want = new Set(souls.map((s) => s.id));
  // существующие сущности
  for (const e of d.getEntities({ type: SOUL })) {
    const sid = e.getDynamicProperty("fl3:id");
    if (sid === undefined) { adopt(e); continue; }
    const r = RT.ents.get(sid);
    if (!want.has(sid) || (r && r.e.id !== e.id)) { try { e.remove(); } catch { } if (r && r.e.id === e.id) RT.ents.delete(sid); continue; }
    if (!r) RT.ents.set(sid, mkRender(e, M.souls.get(sid)));
  }
  for (const [sid, r] of RT.ents) if (!want.has(sid) || !r.e.isValid) { try { r.e.remove(); } catch { } RT.ents.delete(sid); }
  for (const s of souls) {
    if (RT.ents.has(s.id)) continue;
    try {
      const e = d.spawnEntity(SOUL, toWorld(s.x, s.y, s.z));
      e.setDynamicProperty("fl3:id", s.id);
      try { e.setProperty("fl:look", look(s.ge)); } catch { }
      RT.ents.set(s.id, mkRender(e, s));
    } catch { }
  }
  // существа
  const cres = [...Z.beasts.map((c) => [BEAST, c]), ...Z.shades.map((c) => [SHADE, c])].slice(0, MAX_CRE * 2);
  const wantC = new Set(cres.map(([, c]) => c.id));
  for (const type of [BEAST, SHADE]) for (const e of d.getEntities({ type })) {
    const cid = e.getDynamicProperty("fl3:cid");
    const r = RT.cres.get(cid);
    if (!wantC.has(cid) || !r || r.e.id !== e.id) { try { e.remove(); } catch { } if (r && r.e.id === e.id) RT.cres.delete(cid); }
  }
  for (const [cid, r] of RT.cres) if (!wantC.has(cid) || !r.e.isValid) { try { r.e.remove(); } catch { } RT.cres.delete(cid); }
  for (const [type, c] of cres) {
    if (RT.cres.has(c.id)) continue;
    try { const e = d.spawnEntity(type, toWorld(c.x, c.y, c.z)); e.setDynamicProperty("fl3:cid", c.id); if (type === BEAST) try { e.setProperty("fl:kind", c.kind || 0); } catch { } RT.cres.set(c.id, mkRender(e, c)); } catch { }
  }
}
function mkRender(e, o) {
  const p = o ? toWorld(o.x, o.y, o.z) : e.location;
  return { e, from: { ...p }, to: { ...p }, k: 1, stage: -1, tag: "" };
}
// Сущность без души: яйцо призыва или старая версия — превращаем в нового человека
function adopt(e) {
  const l = e.location;
  let old = null;
  try { old = JSON.parse(e.getDynamicProperty("fl:soul") || "null"); } catch { }
  try { e.remove(); } catch { }
  if (!Z.ready) {
    if (!RT.init) { startInit(l); RT.pendingFounders = [{ l, name: old?.name }]; }
    else (RT.pendingFounders = RT.pendingFounders || []).push({ l, name: old?.name });
    return;
  }
  founderAt(l, old?.name);
}
export function founderAt(l, name) {
  const g = toGrid(l);
  if (!inside(g.x, Math.max(0, g.y), g.z)) { world.sendMessage("§cЭто за краем мира душ. Подойди ближе к центру."); return null; }
  let y = g.y;
  if (!standable(g.x, y, g.z)) y = surfaceY(g.x, g.z);
  if (!standable(g.x, y, g.z)) { world.sendMessage("§cЗдесь негде стоять."); return null; }
  const s = Soul.create({ x: g.x, y, z: g.z, age: 16 });
  s.hunger = 0.2;
  if (name) s.name = name;
  chronicle(`Наблюдатель посадил зерно души. Пробудился человек ${s.name}.`, true);
  return s;
}

function renderTick(stepFrac) {
  for (const [sid, r] of RT.ents) {
    const s = M.souls.get(sid);
    if (!s || !r.e.isValid) continue;
    const to = toWorld(s.x, s.y, s.z);
    if (to.x !== r.to.x || to.y !== r.to.y || to.z !== r.to.z) { r.from = curPos(r); r.to = to; r.k = 0; }
    r.k = Math.min(1, r.k + stepFrac);
    try { r.e.teleport(curPos(r), { rotation: { x: 0, y: YAW[s.dir] } }); } catch { }
    const walking = r.k < 1;
    if (walking !== r.walk) { r.walk = walking; try { r.e.setProperty("fl:walk", walking); } catch { } }
    const st = s.stage();
    if (st !== r.stage) { r.stage = st; try { r.e.triggerEvent(STAGE_EV[st]); } catch { } }
    const tag = `§f${s.name}` + (Store.UI.showThoughts ? ` §7${Math.floor(s.age)}\n§b${s.th}` : "");
    if (tag !== r.tag) { r.tag = tag; try { r.e.nameTag = tag; } catch { } }
  }
  for (const c of [...Z.beasts, ...Z.shades]) {
    const r = RT.cres.get(c.id);
    if (!r || !r.e.isValid) continue;
    const to = toWorld(c.x, c.y, c.z);
    if (to.x !== r.to.x || to.y !== r.to.y || to.z !== r.to.z) { r.from = curPos(r); r.to = to; r.k = 0; }
    r.k = Math.min(1, r.k + stepFrac);
    try { r.e.teleport(curPos(r), { rotation: { x: 0, y: YAW[c.dir || 0] } }); } catch { }
  }
}
const curPos = (r) => ({ x: r.from.x + (r.to.x - r.from.x) * r.k, y: r.from.y + (r.to.y - r.from.y) * r.k, z: r.from.z + (r.to.z - r.from.z) * r.k });

function onDeaths(dead) {
  for (const s of dead) {
    const r = RT.ents.get(s.id);
    if (r) { try { dim().spawnParticle("minecraft:totem_particle", r.e.location); } catch { } try { r.e.remove(); } catch { } RT.ents.delete(s.id); }
  }
}

// ---------------------------------------------------------------------
//  Прыжок во времени
// ---------------------------------------------------------------------
export function startJump(years, player) {
  if (RT.jump || !Z.ready) return false;
  Z.gods = []; Z.mobs = [];
  RT.jump = {
    target: Z.step + Math.round(years * DAY), from: Z.step, years, player,
    pop0: M.souls.size, births0: M.births, deaths0: { ...M.deaths }, firsts0: new Set(Object.keys(M.firsts)),
    chron0: M.chronicle.length, cmds0: M.cmds.filter((c) => c.found).length, gen0: M.maxGen, t0: Date.now(),
  };
  Z.realNight = null;
  return true;
}
export function stopJump() { if (RT.jump) RT.jump.target = Z.step; }
function jumpTick() {
  const j = RT.jump, t0 = Date.now();
  let dead = [];
  while (Z.step < j.target && Date.now() - t0 < 40) dead = dead.concat(worldStep());
  onDeaths(dead);
  const done = Z.step >= j.target;
  const pct = Math.floor((Z.step - j.from) / Math.max(1, j.target - j.from) * 100);
  for (const p of world.getAllPlayers()) p.onScreenDisplay.setActionBar(`§dПрыжок во времени: ${pct}% §7(год ${Math.floor(M.year)}, людей: ${M.souls.size})`);
  if (!done) return;
  RT.jump = null;
  j.t1 = Date.now();
  Store.saveAll();
  if (hooks.onJumpDone) hooks.onJumpDone(j);
}

// ---------------------------------------------------------------------
//  Главный цикл
// ---------------------------------------------------------------------
export function tick() {
  RT.tick++;
  if (RT.init) { initTick(); if (Z.ready && RT.pendingFounders) { for (const f of RT.pendingFounders) founderAt(f.l, f.name); RT.pendingFounders = null; } return; }
  if (!Z.ready) {
    // зерно души (яйцо призыва) до создания мира — мир создаётся вокруг него
    if (RT.tick % 10 === 0) for (const e of dim().getEntities({ type: SOUL })) if (e.getDynamicProperty("fl3:id") === undefined) adopt(e);
    return;
  }
  if (RT.jump) { jumpTick(); if (RT.tick % 20 === 0) reconcile(); renderTick(1); writeBack(60); return; }
  const tod = world.getTimeOfDay();
  Z.realNight = tod >= 13000 && tod < 23000;
  // Наблюдатели (игроки) внутри мира душ — для них это странные существа, «боги»
  Z.gods = [];
  for (const p of world.getAllPlayers()) { const g = toGrid(p.location); if (inside(g.x, Math.max(0, g.y), g.z)) Z.gods.push({ x: g.x, y: g.y, z: g.z, id: "god:" + p.id, p }); }
  if (RT.tick % 200 === 0) maybeExpand();
  // настоящие враждебные мобы Minecraft внутри мира душ — души их видят и могут бить
  if (RT.tick % 10 === 0) {
    Z.mobs = [];
    try {
      const c = toWorld(W >> 1, H >> 1, D >> 1);
      for (const e of dim().getEntities({ families: ["monster"], location: c, maxDistance: Math.max(W, D) })) {
        const g = toGrid(e.location);
        if (inside(g.x, Math.max(0, g.y), g.z)) Z.mobs.push({ x: g.x, y: g.y, z: g.z, e, real: true });
      }
    } catch { }
  }
  const rate = RATE[Store.UI.speed] ?? 0.1;
  if (Store.UI.sky && Store.UI.speed > 1) try { world.setTimeOfDay((tod + Math.min(Store.UI.speed, 20) - 1) % 24000); } catch { }
  RT.acc += rate;
  const t0 = Date.now();
  let dead = [];
  const focus = new Set(RT.ents.keys());
  while (RT.acc >= 1 && Date.now() - t0 < 35) { RT.acc -= 1; dead = dead.concat(worldStep(focus)); }
  if (RT.acc > 3) RT.acc = 0;
  onDeaths(dead);
  if (RT.tick % 20 === 0) reconcile();
  renderTick(rate > 0 ? Math.min(1, rate) : 1);
  writeBack(150);
  if (RT.tick - RT.lastSave > 1200) { RT.lastSave = RT.tick; Store.saveAll(); }
}

// ---------------------------------------------------------------------
//  Кристаллы памяти: извлечь и вернуть разум
// ---------------------------------------------------------------------
export function extractTo(player, s) {
  const inv = player.getComponent("minecraft:inventory").container;
  for (let i = 0; i < inv.size; i++) {
    const it = inv.getItem(i);
    if (it?.typeId !== "fl:memory_shard" || it.getDynamicProperty("fl3:mind")) continue;
    const data = JSON.stringify(Store.soulToData(s));
    it.setDynamicProperty("fl3:mind", data);
    it.nameTag = `§dПамять: ${s.name}`;
    it.setLore([`§7Возраст: ${Math.floor(s.age)}`, `§7Поколение: ${s.gen}`, "§7Разум заморожен. Время для него не идёт."]);
    inv.setItem(i, it);
    removeSoul(s, `${s.name} исчез из мира — Наблюдатель забрал его разум в кристалл.`);
    return true;
  }
  return false;
}
export function removeSoul(s, text) {
  M.souls.delete(s.id);
  const r = RT.ents.get(s.id);
  if (r) { try { dim().spawnParticle("minecraft:totem_particle", r.e.location); } catch { } try { r.e.remove(); } catch { } RT.ents.delete(s.id); }
  for (const o of M.souls.values()) if (o.kin.includes(s.id)) { o.remember(`${s.name} исчез. Просто исчез...`); o.th = `Куда пропал ${s.name}?`; }
  chronicle(text);
  Store.saveAll();
}
export function releaseFrom(player, item, slot) {
  if (!Z.ready) { player.sendMessage("§cСначала создай мир душ."); return; }
  const hit = player.getBlockFromViewDirection({ maxDistance: 12 });
  if (!hit) { player.sendMessage("§eПосмотри на землю, куда выпустить разум."); return; }
  const g = toGrid({ x: hit.block.x, y: hit.block.y + 1, z: hit.block.z });
  if (!inside(g.x, g.y, g.z) || !standable(g.x, g.y, g.z)) { player.sendMessage("§cСюда нельзя — это вне мира душ или место занято."); return; }
  const s = Store.soulFromData(JSON.parse(item.getDynamicProperty("fl3:mind")), { newId: true });
  s.x = g.x; s.y = g.y; s.z = g.z;
  s.remember("Тьма... и снова свет. Сколько прошло времени?");
  s.th = "Где я?.. Я снова здесь?";
  M.souls.set(s.id, s);
  archive(s);
  const blank = new ItemStack("fl:memory_shard", 1);
  player.getComponent("minecraft:inventory").container.setItem(slot, blank);
  chronicle(`${s.name} вернулся в мир из кристалла памяти.`, true);
  Store.saveAll();
}
