// =====================================================================
//  Связь мира душ с настоящим Minecraft: создание мира из блоков,
//  отображение душ и существ, перенос построек, прыжок во времени.
// =====================================================================
import { world, system, BlockPermutation, ItemStack } from "@minecraft/server";
import { BUILT } from "./grid.js";
import { Z, T, W, H, D, I, XYZ, inside, get, set, solid, protKey, fromReal, TO_REAL, rebuildTop, makeCommands, makeSyllables, surfaceY, standable, DAY, setSize, CMD_DEFS, NSYM, growTree, isLight } from "./grid.js";
import { M, Soul, hooks, chronicle, look, archive, headOf, bodyOf, randomGenes, GOD_ID, GOD_LOOK, shiftHomes } from "./soul.js";
import { worldStep } from "./sim.js";
import * as Store from "./store.js";
import { boostWife } from "./relations.js";

export const SOUL = "fl:fluctlight", BEAST = "fl:beast", SHADE = "fl:shade";
export const RT = { init: null, jump: null, acc: 0, tick: 0, ents: new Map(), cres: new Map(), lastSave: 0 };
const dim = () => world.getDimension("overworld");
export const dimension = dim;
const RATE = { 0: 0, 1: 0.1, 5: 0.5, 20: 2, 100: 10 };
const MAX_EMB = 80, MAX_CRE = 0;

export const toGrid = (l) => ({ x: Math.floor(l.x) - Z.origin.x, y: Math.floor(l.y) - Z.origin.y, z: Math.floor(l.z) - Z.origin.z });
export const toWorld = (x, y, z) => ({ x: Z.origin.x + x + 0.5, y: Z.origin.y + y, z: Z.origin.z + z + 0.5 });
const YAW = [180, -90, 0, 90];

// ---------------------------------------------------------------------
//  Создание мира душ из настоящих блоков
// ---------------------------------------------------------------------
// Мир для людей начинается там, где стоишь ты — на поверхности или в пещере
export function startInit(loc, { keepSouls = false, size = 96, founders = false, player = null } = {}) {
  if (RT.init) return false;
  const gy = Math.floor(loc.y) - 1;
  const origin = { x: Math.floor(loc.x) - (size >> 1), y: gy - 9, z: Math.floor(loc.z) - (size >> 1) };
  RT.init = { origin, x: 0, w: size, d: size, cells: new Uint8Array(size * H * size), keepSouls, founders, at: { ...loc }, player };
  world.sendMessage("§bЛюди пробуждаются...");
  return true;
}
// Расширение мира: старая часть сохраняется, новые края читаются из настоящих блоков
// Мир растёт туда, куда уходят люди (до 256×256), если та местность загружена
const MAX_SIZE = 512, STEP = 48, NEAR_EDGE = 12;
function loaded(x, z) { try { return !!dim().getBlock({ x, y: Z.origin.y + 8, z }); } catch { return false; } }
export function maybeExpand() {
  if (RT.init || RT.jump || !Z.ready) return;
  const who = [...M.souls.values(), ...Z.gods];
  let l = 0, r = 0, f = 0, b = 0;
  if (W < MAX_SIZE) { if (who.some((c) => c.x < NEAR_EDGE)) l = STEP; if (who.some((c) => c.x >= W - NEAR_EDGE)) r = STEP; }
  if (D < MAX_SIZE) { if (who.some((c) => c.z < NEAR_EDGE)) f = STEP; if (who.some((c) => c.z >= D - NEAR_EDGE)) b = STEP; }
  if (W + l + r > MAX_SIZE) { r = 0; l = Math.min(l, MAX_SIZE - W); }
  if (D + f + b > MAX_SIZE) { b = 0; f = Math.min(f, MAX_SIZE - D); }
  // расширяем только в загруженную сторону
  const ox = Z.origin.x, oz = Z.origin.z, mz = oz + (D >> 1), mx = ox + (W >> 1);
  if (l && !loaded(ox - l, mz)) l = 0;
  if (r && !loaded(ox + W + r - 1, mz)) r = 0;
  if (f && !loaded(mx, oz - f)) f = 0;
  if (b && !loaded(mx, oz + D + b - 1)) b = 0;
  if (!l && !r && !f && !b) return;
  const w = W + l + r, d = D + f + b;
  const origin = { x: Z.origin.x - l, y: Z.origin.y, z: Z.origin.z - f };
  RT.init = { origin, x: 0, w, d, cells: new Uint8Array(w * H * d), expand: { offX: l, offZ: f, oldW: W, oldD: D, cells: Z.cells } };
}
function initTick() {
  const it = RT.init, d = dim(), t0 = Date.now(), ex = it.expand;
  const idx = (x, y, z) => (y * it.d + z) * it.w + x;
  while (it.x < it.w && Date.now() - t0 < 30) {
    for (let z = 0; z < it.d; z++) for (let y = 0; y < H; y++) {
      if (ex) {
        const ox = it.x - ex.offX, oz = z - ex.offZ;
        if (ox >= 0 && ox < ex.oldW && oz >= 0 && oz < ex.oldD) { it.cells[idx(it.x, y, z)] = ex.cells[(y * ex.oldD + oz) * ex.oldW + ox]; continue; }
      }
      let id;
      try { id = d.getBlock({ x: it.origin.x + it.x, y: it.origin.y + y, z: it.origin.z + z })?.typeId; } catch { }
      const ct = id ? fromReal(id) : T.FIXED;
      it.cells[idx(it.x, y, z)] = ct;
      if (BUILT.has(ct) && !RT.noProtScan) Z.prot.add(`${it.origin.x + it.x},${it.origin.y + y},${it.origin.z + z}`);
    }
    it.x++;
  }
  if (!ex) for (const p of world.getAllPlayers()) p.onScreenDisplay.setActionBar(`§bЛюди пробуждаются: ${Math.floor(it.x / it.w * 100)}%`);
  if (it.x < it.w) return;
  if (ex) return finishExpand(it);
  // готово
  setSize(it.w, it.d);
  Z.origin = it.origin; Z.cells = it.cells;
  Z.crops = new Map(); Z.bushes = new Map(); Z.saplings = new Map(); Z.torches = new Set(); Z.dirty = new Set(); Z.texts = new Map(); Z.fires = new Map();
  Z.beasts = []; Z.shades = [];
  rebuildTop();
  for (let i = 0; i < Z.cells.length; i++) {
    const t = Z.cells[i];
    if (t === T.CROP) Z.crops.set(i, 3); else if (t === T.BUSH) Z.bushes.set(i, 0); else if (t === T.SAPLING) Z.saplings.set(i, 300);
    if (isLight(t)) Z.torches.add(i);
    if (t === T.FIRE) Z.fires.set(i, 30);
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
  if (it.founders) spawnFounders(it.at, it.player);
  Store.saveAll();

}

// ---------------------------------------------------------------------
//  Начало: только Вождь и его жена. Остальные — их потомки и странники.
// ---------------------------------------------------------------------
export const WIFE_LOOK = 3;
function spawnFounders(at, player) {
  const g = toGrid(at);
  M.flags.founders = true;
  let spot = null;
  for (let r = 1; r <= 6 && !spot; r++) for (let dx = -r; dx <= r && !spot; dx++) for (let dz = -r; dz <= r && !spot; dz++)
    for (const dy of [0, 1, -1, 2, -2]) if (standable(g.x + dx, g.y + dy, g.z + dz)) { spot = [g.x + dx, g.y + dy, g.z + dz]; break; }
  const [x, y, z] = spot || [g.x, g.y, g.z];
  if (!M.god) M.god = { name: player?.name || "Вождь", ge: godGenes(), spouse: null };
  M.people[GOD_ID] = { n: M.god.name + " (Вождь)", x: 0, p: [], b: 0, g: 0 };
  const w = Soul.create({ x, y, z, age: 19 + Math.random() * 2, genes: randomGenes(1) });
  w.ge.head = WIFE_LOOK; w.ge.body = WIFE_LOOK; w.hunger = 0.1;
  w.royal = true; M.god.spouse = w.id; w.spouse = GOD_ID; w.wife = true; boostWife(w);
  w.remember("Я открыла глаза. Рядом — он. Мой муж, Вождь.");
  w.th = "Где мы?.. Ты рядом — значит, всё хорошо.";
  archive(w);
  Store.UI.speed = 1;
  chronicle(`Мир пробудился. Первые люди — Вождь и его жена ${w.name}.`, true);
}
// Странники: когда взрослым детям не с кем создать семью (одни родственники), издалека приходит чужой человек
export function wanderers() {
  if (!M.flags.founders || Z.step % 600) return;
  const adults = [...M.souls.values()].filter((s) => s.age >= 16 && !s.wife && (s.spouse == null || !M.souls.has(s.spouse)));
  for (const s of adults) {
    const partner = adults.find((o) => o !== s && o.sex() !== s.sex() && !s.kin.includes(o.id) && !(o.par || []).some((p) => (s.par || []).includes(p)));
    if (partner) continue;
    if (Math.random() > 0.15) return; // приходят редко
    const sex = 1 - s.sex();
    const slots = sex === 0 ? [0, 1] : [2, 4, 5, 6];
    for (let t = 0; t < 40; t++) {
      const a = Math.random() * 6.28, r = 12 + Math.random() * 6;
      const x = Math.round(s.x + Math.cos(a) * r), zz = Math.round(s.z + Math.sin(a) * r), yy = surfaceY(x, zz);
      if (!standable(x, yy, zz)) continue;
      const w = Soul.create({ x, y: yy, z: zz, age: 16 + Math.random() * 8, genes: randomGenes(sex) });
      w.ge.head = slots[Math.floor(Math.random() * slots.length)]; w.ge.body = slots[Math.floor(Math.random() * slots.length)]; w.hunger = 0.4; w.stranger = true;
      w.remember(sex === 1 ? "Я пришла издалека. Здесь живут люди." : "Я пришёл издалека. Здесь живут люди.");
      archive(w);
      chronicle(`Издалека ${sex === 1 ? "пришла чужая женщина" : "пришёл чужой мужчина"} — ${w.name}.`, true);
      return;
    }
    return;
  }
}
// Божественная кровь: дети Вождя наследуют сильный дар маны и долгую жизнь
function godGenes() {
  const g = randomGenes(0);
  // божественная кровь: сильный дар маны, долголетие, без наследственной болезни
  for (const k of ["mag", "life"]) g.gn.poly[k] = g.gn.poly[k].map(() => [1, 1]);
  g.gn.dis = ["D", "D"];
  g.mag = 1; g.life = 95; g.sick = false; g.carrier = false; g.head = GOD_LOOK; g.body = GOD_LOOK;
  return g;
}
function finishExpand(it) {
  const { offX, offZ, oldW, oldD } = it.expand;
  const remap = (i) => { const x = i % oldW, z = Math.floor(i / oldW) % oldD, y = Math.floor(i / (oldW * oldD)); return (y * it.d + (z + offZ)) * it.w + (x + offX); };
  const mapM = (m) => new Map([...m].map(([i, v]) => [remap(i), v]));
  Z.crops = mapM(Z.crops); Z.bushes = mapM(Z.bushes); Z.saplings = mapM(Z.saplings); Z.texts = mapM(Z.texts); Z.fires = mapM(Z.fires);
  Z.torches = new Set([...Z.torches].map(remap)); Z.dirty = new Set([...Z.dirty].map(remap));
  setSize(it.w, it.d);
  Z.origin = it.origin; Z.cells = it.cells;
  for (const c of [...M.souls.values(), ...Z.beasts, ...Z.shades]) { c.x += offX; c.z += offZ; }
  for (const s of M.souls.values()) s.visit = [];
  shiftHomes(offX, offZ);
  rebuildTop();
  RT.init = null;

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
// Дверь и кровать в настоящем мире — из двух блоков с состояниями (направление, верх/низ, голова/ноги)
const BED_V = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // направление кровати в Bedrock: 0 юг, 1 запад, 2 север, 3 восток (от ног к голове)
function realAt(x, y, z) { try { return dim().getBlock({ x: Z.origin.x + x, y: Z.origin.y + y, z: Z.origin.z + z }); } catch { return null; } }
function resolveAny(ids, states) { for (const id of ids) { try { return BlockPermutation.resolve(id, states); } catch { } } return null; }
// true — записано (или нечего писать); false — чанк не загружен, повторим позже
function writePair(i, t, lk, x, y, z) {
  const cells = [], blocks = [];
  if (t === T.DOOR) {
    const y0 = lk.half === 0 ? y : y - 1;
    cells.push([x, y0, z], [x, y0 + 1, z]);
  } else {
    const [vx, vz] = BED_V[lk.f & 3];
    const fx = x - (lk.head ? vx : 0), fz = z - (lk.head ? vz : 0);
    cells.push([fx, y, fz], [fx + vx, y, fz + vz]);
  }
  for (const c of cells) { const b = realAt(...c); if (!b) return false; blocks.push(b); }
  if (t === T.DOOR) {
    const st = (up) => ({ direction: lk.f & 3, door_hinge_bit: false, open_bit: false, upper_block_bit: up });
    const lo = resolveAny(["minecraft:wooden_door"], st(false)), up = resolveAny(["minecraft:wooden_door"], st(true));
    try { if (!lo || !up) throw 0; blocks[0].setPermutation(lo); blocks[1].setPermutation(up); }
    catch { try { blocks[0].setType("minecraft:fence_gate"); blocks[1].setType("minecraft:air"); } catch { } }
  } else {
    const st = (head) => ({ direction: lk.f & 3, head_piece_bit: head, occupied_bit: false });
    const ids = ["minecraft:bed", "minecraft:red_bed"];
    const foot = resolveAny(ids, st(false)), head = resolveAny(ids, st(true));
    try { if (!foot || !head) throw 0; blocks[0].setPermutation(foot); blocks[1].setPermutation(head); }
    catch { try { blocks[0].setType("minecraft:hay_block"); blocks[1].setType("minecraft:air"); } catch { } }
  }
  for (const c of cells) Z.dirty.delete(I(...c));
  return true;
}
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
    const t = Z.cells[i];
    if ((t === T.DOOR || t === T.BED) && Z.look.has(protKey(x, y, z))) {
      if (!writePair(i, t, Z.look.get(protKey(x, y, z)), x, y, z)) continue;
      Z.dirty.delete(i);
      continue;
    }
    Z.dirty.delete(i);
    if (t === T.FIXED || t === T.FENCE) continue;
    if (t === T.DOOR && /_door$|fence_gate$/.test(b.typeId)) continue; // настоящую дверь/калитку не трогаем
    if (fromReal(b.typeId) === t && t !== T.CROP && t !== T.BUSH) continue;
    try {
      if (t === T.CROP) b.setPermutation(BlockPermutation.resolve("minecraft:wheat", { growth: Math.min(7, Z.crops.get(i) || 0) }));
      else if (t === T.BUSH) b.setPermutation(BlockPermutation.resolve("minecraft:sweet_berry_bush", { growth: Z.bushes.get(i) === 0 ? 3 : 1 }));
      else b.setType(TO_REAL[t] || "minecraft:air");
    } catch { try { b.setType(TO_REAL[t] || "minecraft:air"); } catch { } }
  }
}

// Настоящий мир меняется сам (пожары, взрывы, вода, лава, постройки) — сверяемся вокруг игроков
const SYNC_R = 20;
function syncTick(budget) {
  const ps = world.getAllPlayers();
  if (!ps.length) return;
  const p = ps[RT.tick % ps.length], g = toGrid(p.location), d = dim();
  if (!inside(g.x, Math.max(0, Math.min(H - 1, g.y)), g.z)) return;
  const side = SYNC_R * 2 + 1;
  RT.syncPtr = RT.syncPtr || 0;
  for (let n = 0; n < budget; n++) {
    const k = RT.syncPtr++ % (side * side * H);
    const x = g.x - SYNC_R + (k % side), z = g.z - SYNC_R + (Math.floor(k / side) % side), y = Math.floor(k / (side * side));
    if (!inside(x, y, z)) continue;
    const i = I(x, y, z);
    if (Z.dirty.has(i)) continue;
    let id;
    try { id = d.getBlock({ x: Z.origin.x + x, y: Z.origin.y + y, z: Z.origin.z + z })?.typeId; } catch { }
    if (!id) continue;
    const t = fromReal(id), cur = Z.cells[i];
    if (t !== cur) set(x, y, z, t, true);
  }
}
export const PREY = ["minecraft:cow", "minecraft:pig", "minecraft:sheep", "minecraft:chicken", "minecraft:rabbit", "minecraft:goat", "minecraft:mooshroom"];
// Положение настоящих мобов и животных обновляется перед каждым шагом — даже при ускорении ×100
function refreshMobs() { for (const m of [...Z.mobs, ...Z.prey]) { try { const g = toGrid(m.e.location); m.x = g.x; m.y = g.y; m.z = g.z; } catch { } } const alive = (m) => { try { return m.e.isValid; } catch { return false; } }; Z.mobs = Z.mobs.filter(alive); Z.prey = Z.prey.filter(alive); }

// ---------------------------------------------------------------------
//  Отображение душ и существ
// ---------------------------------------------------------------------
function nearestPlayerDist(s, players) {
  let bd = 1e9;
  for (const p of players) { const g = toGrid(p.location); bd = Math.min(bd, Math.abs(g.x - s.x) + Math.abs(g.z - s.z)); }
  return bd;
}
// слоты основателей с тонкими (как у Алекс) руками
const SLIM = new Set([2, 3, 4, 5, 6, 7]);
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
      try { e.setProperty("fl:head", headOf(s.ge)); e.setProperty("fl:body", bodyOf(s.ge)); e.setProperty("fl:slim", SLIM.has(bodyOf(s.ge))); } catch { }
      RT.ents.set(s.id, mkRender(e, s));
    } catch { }
  }
  // существа
  const cres = []; // своих существ аддон не создаёт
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
    if (!RT.init) startInit(l, { founders: true });
    else (RT.pendingFounders = RT.pendingFounders || []).push({ l, name: old?.name });
    return;
  }
  founderAt(l, old?.name);
}
export function founderAt(l, name, quiet = false) {
  const g = toGrid(l);
  if (!inside(g.x, Math.max(0, g.y), g.z)) { world.sendMessage("§cЭто за краем мира душ. Подойди ближе к центру."); return null; }
  let y = g.y;
  if (!standable(g.x, y, g.z)) y = surfaceY(g.x, g.z);
  if (!standable(g.x, y, g.z)) { world.sendMessage("§cЗдесь негде стоять."); return null; }
  const s = Soul.create({ x: g.x, y, z: g.z, age: 16 });
  s.hunger = 0.2;
  if (name) s.name = name;
  if (!quiet) chronicle(`Вождь призвал нового человека — ${s.name}.`, true);
  return s;
}

function nearestPlayerTo(l) {
  let b = null, bd = 1e9;
  for (const p of world.getAllPlayers()) { const d = Math.hypot(p.location.x - l.x, p.location.z - l.z); if (d < bd) { bd = d; b = p; } }
  return b;
}
// ---------------------------------------------------------------------
//  Настоящие двери: душа подходит — дверь открывается, прошла — закрывается
// ---------------------------------------------------------------------
const FRONT = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const DOORS = new Map(); // "x,y,z" настоящей половинки двери, которую открыли мы -> тик, до которого держим открытой
RT.doors = DOORS;
const isDoorId = (id) => /_door$|fence_gate$/.test(id || "");
function setOpen(b, open) {
  const perm = b.permutation;
  if (perm.getState("open_bit") === open) return false;
  b.setPermutation(perm.withState("open_bit", open));
  return true;
}
function openDoorAt(wl) {
  const d = dim();
  let b;
  try { b = d.getBlock(wl); } catch { }
  if (!b || !isDoorId(b.typeId)) return;
  const halves = [b];
  if (!b.typeId.endsWith("fence_gate")) {
    try { const up = b.permutation.getState("upper_block_bit"); const o = d.getBlock({ x: wl.x, y: wl.y + (up ? -1 : 1), z: wl.z }); if (o && o.typeId === b.typeId) halves.push(o); } catch { }
  }
  for (const h of halves) {
    const key = `${h.x},${h.y},${h.z}`;
    const rec = DOORS.get(key);
    if (rec) { rec.until = RT.tick + 40; continue; }
    try { if (setOpen(h, true)) DOORS.set(key, { until: RT.tick + 40 }); } catch { }
  }
}
function doorTick() {
  if (Z.ready && RT.tick % 2 === 0) {
    for (const s of M.souls.values()) {
      if (!RT.ents.has(s.id)) continue;
      const [dx, dz] = FRONT[s.dir | 0];
      for (const k of [0, 1, 2]) for (const dy of [0, 1]) {
        const x = s.x + dx * k, y = s.y + dy, z = s.z + dz * k;
        if (get(x, y, z) === T.DOOR) openDoorAt({ x: Z.origin.x + x, y: Z.origin.y + y, z: Z.origin.z + z });
      }
    }
  }
  if (!DOORS.size) return;
  const d = dim();
  for (const [key, rec] of [...DOORS]) {
    if (rec.until > RT.tick) continue;
    const [x, y, z] = key.split(",").map(Number);
    let b;
    try { b = d.getBlock({ x, y, z }); } catch { }
    if (!b) continue; // чанк не загружен — закроем позже
    try { if (isDoorId(b.typeId)) setOpen(b, false); } catch { }
    DOORS.delete(key);
  }
}
function renderTick(stepFrac) {
  for (const [sid, r] of RT.ents) {
    const s = M.souls.get(sid);
    if (!s || !r.e.isValid) continue;
    const to = toWorld(s.x, s.y, s.z);
    if (get(s.x, s.y, s.z) === T.WATER) to.y -= 0.55; // в воде — плывёт, по грудь в воде
    // малыш на руках у матери — рядом с ней, а не внутри неё
    if (s.age < 4 && [...M.souls.values()].some((o) => o !== s && o.x === s.x && o.z === s.z && o.age >= 4)) { const k = (s.id % 2 ? 1 : -1) * 0.55; if (s.dir % 2) to.z += k; else to.x += k; }
    if (s.pose === 2 && s.poseAt) { to.x = s.poseAt.x; to.y = s.poseAt.y; to.z = s.poseAt.z; } // лежит на настоящей кровати
    if (to.x !== r.to.x || to.y !== r.to.y || to.z !== r.to.z) { r.from = softPos(r); r.to = to; r.k = 0; r.moveT = RT.tick; }
    r.k = Math.min(1, r.k + stepFrac);
    // взгляд: по направлению шага; к собеседнику (разговор) и к Вождю (lookAt) — плавно, без рывков
    let yaw = YAW[s.dir];
    const mv = r.k < 1 && (r.to.x !== r.from.x || r.to.z !== r.from.z);
    if (mv) yaw = -Math.atan2(r.to.x - r.from.x, r.to.z - r.from.z) * 180 / Math.PI;
    else if (s.talkWith != null && (s.talkUntil || 0) > Z.step) {
      const q = RT.ents.get(s.talkWith);
      if (q && q.e.isValid) { const ql = q.e.location, l = r.e.location; yaw = -Math.atan2(ql.x - l.x, ql.z - l.z) * 180 / Math.PI; }
    }
    if (s.lookAt && r.k >= 1) {
      const p = nearestPlayerTo(r.e.location);
      if (p) yaw = -Math.atan2(p.location.x - r.e.location.x, p.location.z - r.e.location.z) * 180 / Math.PI;
    }
    if (s.pose === 2 && s.poseAt && s.poseAt.yaw != null) yaw = s.poseAt.yaw; // лежит вдоль кровати (ногами к ногам кровати)
    if (r.yaw === undefined) r.yaw = yaw;
    const dyaw = ((yaw - r.yaw + 540) % 360) - 180;
    r.yaw += Math.abs(dyaw) < 2 ? dyaw : Math.max(-30, Math.min(30, dyaw * 0.35)); // сглаженный поворот головы и тела
    try { r.e.teleport(softPos(r), { rotation: { x: 0, y: r.yaw } }); } catch { }
    const pose = s.pose || 0, act = s.anim || 0;
    if (pose !== r.pose) { r.pose = pose; try { r.e.setProperty("fl:pose", pose); } catch { } }
    if (act !== r.act) { r.act = act; try { r.e.setProperty("fl:act", act); } catch { } }
    if (r.k < 1) r.walkT = RT.tick;
    const walking = !pose && (r.k < 1 || RT.tick - (r.walkT || 0) < 3); // не мигает между шагами
    if (walking !== r.walk) { r.walk = walking; try { r.e.setProperty("fl:walk", walking); } catch { } }
    const st = s.stage();
    if (st !== r.stage) { r.stage = st; try { r.e.triggerEvent(STAGE_EV[st]); } catch { } }
    const royal = s.royal || (M.god && M.god.spouse === s.id);
    const tag = `${royal ? "§6" : "§f"}${s.name}` + (Store.UI.showThoughts ? ` §7${Math.floor(s.age)}\n§b${s.th}` : (s.thHold || 0) > Z.step ? `\n§f${s.th}` : "");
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
// Позиция «по-человечески»: вверх на блок — небольшая дуга прыжка, вниз — ускорение падения
const softPos = (r) => {
  const k = r.k, dy = r.to.y - r.from.y;
  let y;
  if (dy > 0.4) y = r.from.y + dy * k + Math.sin(Math.PI * k) * 0.28 * Math.min(1, dy);
  else if (dy < -0.4) y = r.from.y + dy * (k < 1 ? k * k * (0.35 + 0.65 * k) : 1);
  else y = r.from.y + dy * k;
  return { x: r.from.x + (r.to.x - r.from.x) * k, y, z: r.from.z + (r.to.z - r.from.z) * k };
};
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
// настоящие звери и враждебные мобы Minecraft внутри мира душ
function scanMobs() {
  Z.prey = [];
  try {
    const c = toWorld(W >> 1, H >> 1, D >> 1);
    for (const t of PREY) for (const e of dim().getEntities({ type: t, location: c, maxDistance: Math.max(W, D) })) {
      const g = toGrid(e.location);
      if (inside(g.x, Math.max(0, g.y), g.z)) Z.prey.push({ x: g.x, y: g.y, z: g.z, e, real: true, type: t });
    }
  } catch { }
  Z.mobs = [];
  try {
    const c = toWorld(W >> 1, H >> 1, D >> 1);
    for (const e of dim().getEntities({ families: ["monster"], location: c, maxDistance: Math.max(W, D) })) {
      const g = toGrid(e.location);
      if (inside(g.x, Math.max(0, g.y), g.z)) Z.mobs.push({ x: g.x, y: g.y, z: g.z, e, real: true });
    }
  } catch { }
}
export function startJump(years, player) {
  years = Math.min(years, 20);
  if (RT.jump || !Z.ready) return false;
  Z.gods = [];
  RT.jump = {
    target: Z.step + Math.round(years * 2400), from: Z.step, years, player,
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
  if (RT.tick % 10 === 0) scanMobs();
  let k = 0;
  while (Z.step < j.target && Date.now() - t0 < 40) { if (++k % 40 === 0 && (Z.mobs.length || Z.prey.length)) refreshMobs(); dead = dead.concat(worldStep()); }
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
  if (RT.tick % 4 === 0) scanMobs();
  const rate = RATE[Store.UI.speed] ?? 0.1;
  if (Store.UI.sky && Store.UI.speed > 1) try { world.setTimeOfDay((tod + Math.min(Store.UI.speed, 100) - 1) % 24000); } catch { }
  RT.acc += rate;
  const t0 = Date.now();
  let dead = [];
  const focus = new Set(RT.ents.keys());
  while (RT.acc >= 1 && Date.now() - t0 < 35) { RT.acc -= 1; if (Z.mobs.length || Z.prey.length) refreshMobs(); dead = dead.concat(worldStep(focus)); }
  if (RT.acc > 3) RT.acc = 0;
  onDeaths(dead);
  if (RT.tick % 20 === 0) reconcile();
  renderTick(rate > 0 ? Math.min(1, rate) : 1);
  doorTick();
  writeBack(150);
  syncTick(400);
  // бессмертие Вождя
  if (M.flags.immortal !== false && M.god && RT.tick % 100 === 0) for (const p of world.getAllPlayers()) {
    try { p.addEffect("resistance", 220, { amplifier: 4, showParticles: false }); p.addEffect("fire_resistance", 220, { showParticles: false }); p.addEffect("regeneration", 220, { amplifier: 1, showParticles: false }); } catch { }
  }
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

// ---------------------------------------------------------------------
//  Начать историю заново: все люди и их мир стираются (Банк душ остаётся)
// ---------------------------------------------------------------------
export function resetWorld() {
  if (RT.jump) RT.jump = null;
  RT.init = null;
  for (const r of RT.ents.values()) try { r.e.remove(); } catch { }
  RT.ents.clear();
  try { for (const e of dim().getEntities({ type: SOUL })) e.remove(); } catch { }
  try {
    for (const id of world.getDynamicPropertyIds()) {
      if ((id.startsWith("fl3:") || id.startsWith("fl4:")) && !id.startsWith("fl4:bank")) world.setDynamicProperty(id, undefined);
    }
  } catch { try { world.setDynamicProperty("fl3:meta", undefined); } catch { } }
  for (const k of Object.keys(M)) if (!["souls"].includes(k)) delete M[k];
  M.souls.clear();
  Object.assign(M, { nextId: 1, year: 0, births: 0, maxGen: 1, deaths: {}, chronicle: [], firsts: {}, cmds: [], syl: [], lang: [], flags: {}, events: [], people: {}, hist: [], trade: {} });
  Object.assign(Z, { prot: new Set(), ready: false, cells: null, top: null, origin: null, crops: new Map(), bushes: new Map(), saplings: new Map(), torches: new Set(), texts: new Map(), fires: new Map(), dirty: new Set(), beasts: [], shades: [], nextCre: 1, step: 0 });
  Store.UI.speed = 1;
  // память жены в пакете «Разум жены» тоже стирается
  system.run(() => { try { dim().runCommand("scriptevent fl:reset all"); } catch { } });
  world.sendMessage("§eИстория стёрта. Используй Кристалл → «Начать историю здесь».");
}
