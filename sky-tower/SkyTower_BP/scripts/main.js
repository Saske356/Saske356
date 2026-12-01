// =====================================================================
//  Клинки Небесной Башни: мечевые навыки, уровни, HUD и башня с боссами
// =====================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";

const BLADES = { "skt:bronze_blade": 1, "skt:steel_blade": 2, "skt:moon_blade": 3, "skt:star_blade": 4, "skt:dawn_blade": 5 };
const TIER_DMG = [0, 5, 7, 9, 12, 16];
const fl = Math.floor;

// ---------------------------------------------------------------------
//  Уровень игрока
// ---------------------------------------------------------------------
const getN = (p, k, d = 0) => { try { return p.getDynamicProperty(k) ?? d; } catch { return d; } };
const setN = (p, k, v) => { try { p.setDynamicProperty(k, v); } catch { } };
const level = (p) => getN(p, "skt:lvl", 1);
const xpNeed = (l) => fl(30 * Math.pow(l, 1.45));
const maxSP = (p) => 40 + level(p) * 5;
const SP = new Map(), CD = new Map();

function addXp(p, n) {
  let l = level(p), xp = getN(p, "skt:xp") + n;
  while (xp >= xpNeed(l) && l < 60) { xp -= xpNeed(l); l++; onLevelUp(p, l); }
  setN(p, "skt:lvl", l); setN(p, "skt:xp", xp);
}
function onLevelUp(p, l) {
  try { p.onScreenDisplay.setTitle(`§6Уровень ${l}!`, { subtitle: "§fЗдоровье и сила растут", fadeInDuration: 5, stayDuration: 40, fadeOutDuration: 10 }); } catch { }
  try { p.playSound("random.levelup"); } catch { }
  const sk = SKILLS.find((s) => s.lvl === l);
  if (sk) p.sendMessage(`§bНовый мечевой навык: §f${sk.name}§b — ${sk.d}`);
  applyLevelBuffs(p);
}
function applyLevelBuffs(p) {
  const l = level(p);
  try { if (l >= 2) p.addEffect("health_boost", 600, { amplifier: Math.min(9, fl((l - 2) / 2)), showParticles: false }); } catch { }
}
const XP = { "skt:boar": 6, "skt:goblin": 10, "skt:bone_knight": 18, "skt:boar_king": 150, "skt:goblin_chief": 300, "skt:bone_lord": 600 };

// ---------------------------------------------------------------------
//  Мечевые навыки
// ---------------------------------------------------------------------
const view = (p) => { const v = p.getViewDirection(); const n = Math.hypot(v.x, v.z) || 1; return { x: v.x / n, z: v.z / n }; };
function targets(p, loc, r) {
  try {
    return p.dimension.getEntities({ location: loc, maxDistance: r, excludeTypes: ["minecraft:player", "minecraft:item", "minecraft:xp_orb", "minecraft:arrow"], excludeFamilies: ["inanimate", "fluctlight", "fl_beast", "fl_shade"] })
      .filter((e) => e.getComponent("minecraft:health"));
  } catch { return []; }
}
function hit(p, e, dmg, push = 0, up = 0) {
  try { e.applyDamage(dmg, { damagingEntity: p, cause: "entityAttack" }); } catch { }
  if (push || up) try { const d = { x: e.location.x - p.location.x, z: e.location.z - p.location.z }, n = Math.hypot(d.x, d.z) || 1; e.applyKnockback({ x: d.x / n * push, z: d.z / n * push }, up); } catch { }
}
const fx = (p, name, loc) => { try { p.dimension.spawnParticle(name, loc); } catch { } };
const snd = (p, s) => { try { p.dimension.playSound(s, p.location); } catch { } };
const later = (t, f) => system.runTimeout(() => { try { f(); } catch { } }, t);
const scale = (p, tier) => TIER_DMG[tier] * (1 + level(p) * 0.03);

const SKILLS = [
  { id: "lunge", name: "Рассекающий выпад", lvl: 1, sp: 10, cd: 30, d: "рывок вперёд, режущий всех на пути", run(p, t) {
      const v = view(p);
      try { p.applyKnockback({ x: v.x * 2.6, z: v.z * 2.6 }, 0.15); } catch { }
      snd(p, "item.trident.riptide_1");
      const hitSet = new Set();
      for (let i = 1; i <= 6; i++) later(i, () => {
        fx(p, "minecraft:critical_hit_emitter", { x: p.location.x, y: p.location.y + 1, z: p.location.z });
        for (const e of targets(p, p.location, 2.6)) if (!hitSet.has(e.id)) { hitSet.add(e.id); hit(p, e, scale(p, t) * 1.5, 0.6, 0.2); }
      });
    } },
  { id: "whirl", name: "Вихревой круг", lvl: 3, sp: 15, cd: 60, d: "удар по всем врагам вокруг", run(p, t) {
      snd(p, "item.trident.throw");
      for (let a = 0; a < 12; a++) fx(p, "minecraft:critical_hit_emitter", { x: p.location.x + Math.cos(a / 12 * 6.28) * 2.5, y: p.location.y + 1, z: p.location.z + Math.sin(a / 12 * 6.28) * 2.5 });
      for (const e of targets(p, p.location, 3.6)) hit(p, e, scale(p, t) * 1.2, 1.2, 0.3);
    } },
  { id: "triple", name: "Тройной разрез", lvl: 6, sp: 20, cd: 50, d: "три быстрых удара по цели перед тобой", run(p, t) {
      const v = view(p), front = { x: p.location.x + v.x * 2.2, y: p.location.y + 1, z: p.location.z + v.z * 2.2 };
      for (let i = 0; i < 3; i++) later(i * 5, () => {
        snd(p, "game.player.attack.strong");
        fx(p, "minecraft:critical_hit_emitter", front);
        for (const e of targets(p, front, 2)) hit(p, e, scale(p, t), i === 2 ? 1 : 0.1, 0);
      });
    } },
  { id: "skyfall", name: "Небесный удар", lvl: 10, sp: 30, cd: 120, d: "прыжок ввысь и удар о землю", run(p, t) {
      const v = view(p);
      try { p.applyKnockback({ x: v.x * 0.6, z: v.z * 0.6 }, 1.1); p.addEffect("resistance", 60, { amplifier: 4, showParticles: false }); } catch { }
      later(14, () => {
        try { p.applyKnockback({ x: 0, z: 0 }, -2.5); } catch { }
        later(6, () => {
          snd(p, "random.explode");
          fx(p, "minecraft:huge_explosion_emitter", p.location);
          for (const e of targets(p, p.location, 5)) hit(p, e, scale(p, t) * 2, 1.5, 0.8);
        });
      });
    } },
  { id: "dawn", name: "Луч рассвета", lvl: 15, sp: 50, cd: 200, minTier: 4, d: "сияющий луч на 12 блоков (нужен Звёздный клинок или Клинок Зари)", run(p, t) {
      const v = view(p), hitSet = new Set();
      snd(p, "beacon.activate");
      for (let i = 1; i <= 12; i++) {
        const pt = { x: p.location.x + v.x * i, y: p.location.y + 1.2, z: p.location.z + v.z * i };
        later(fl(i / 2), () => {
          fx(p, "minecraft:totem_particle", pt);
          for (const e of targets(p, pt, 1.6)) if (!hitSet.has(e.id)) { hitSet.add(e.id); hit(p, e, scale(p, t) * 3, 1, 0.4); }
        });
      }
    } },
];

function heldBlade(p) {
  try { const it = p.getComponent("minecraft:inventory").container.getItem(p.selectedSlotIndex); return it && BLADES[it.typeId] ? BLADES[it.typeId] : 0; } catch { return 0; }
}
function available(p, tier) { return SKILLS.filter((s) => level(p) >= s.lvl && tier >= (s.minTier || 0)); }

world.afterEvents.itemUse.subscribe((ev) => {
  const p = ev.source, tier = BLADES[ev.itemStack?.typeId];
  if (!tier) {
    if (ev.itemStack?.typeId === "skt:tower_key") system.run(() => towerMenu(p));
    return;
  }
  const av = available(p, tier);
  if (!av.length) return;
  let idx = getN(p, "skt:skill", 0) % av.length;
  if (p.isSneaking) { idx = (idx + 1) % av.length; setN(p, "skt:skill", idx); p.onScreenDisplay.setActionBar(`§bНавык: §f${av[idx].name}`); return; }
  const sk = av[idx];
  const now = system.currentTick, cdKey = p.id + sk.id;
  if ((CD.get(cdKey) || 0) > now) { p.onScreenDisplay.setActionBar(`§7${sk.name}: ещё ${((CD.get(cdKey) - now) / 20).toFixed(1)} с`); return; }
  const sp = SP.get(p.id) ?? maxSP(p);
  if (sp < sk.sp) { p.onScreenDisplay.setActionBar(`§cНе хватает ОН (${fl(sp)}/${sk.sp})`); return; }
  SP.set(p.id, sp - sk.sp);
  CD.set(cdKey, now + sk.cd);
  system.run(() => sk.run(p, tier));
});

// ---------------------------------------------------------------------
//  HUD: уровень, HP, ОН, навык
// ---------------------------------------------------------------------
const bar = (v, n, c) => { const k = Math.max(0, Math.min(n, Math.round(v * n))); return c + "|".repeat(k) + "§8" + "|".repeat(n - k); };
system.runInterval(() => {
  for (const p of world.getAllPlayers()) {
    const ms = maxSP(p);
    SP.set(p.id, Math.min(ms, (SP.get(p.id) ?? ms) + 0.5));
    const tier = heldBlade(p);
    if (!tier && !p.hasTag("skt_hud")) continue;
    let hp = 20, hpm = 20;
    try { const h = p.getComponent("minecraft:health"); hp = h.currentValue; hpm = h.effectiveMax; } catch { }
    const l = level(p), xp = getN(p, "skt:xp");
    const av = tier ? available(p, tier) : [];
    const sk = av.length ? av[getN(p, "skt:skill", 0) % av.length] : null;
    p.onScreenDisplay.setActionBar(
      `§6Ур.${l} §fHP ${bar(hp / hpm, 20, hp / hpm > 0.5 ? "§a" : hp / hpm > 0.25 ? "§e" : "§c")} §f${fl(hp)}/${fl(hpm)}\n` +
      `§bОН ${bar(SP.get(p.id) / ms, 12, "§b")} §7EXP ${bar(xp / xpNeed(l), 8, "§e")}` + (sk ? ` §d[${sk.name}]` : ""));
  }
}, 10);
system.runInterval(() => { for (const p of world.getAllPlayers()) applyLevelBuffs(p); }, 400);

world.afterEvents.entityDie.subscribe((ev) => {
  const killer = ev.damageSource?.damagingEntity, d = ev.deadEntity;
  if (killer?.typeId === "minecraft:player") {
    let n = XP[d.typeId] ?? 0;
    if (!n) try { if (d.matches({ families: ["monster"] })) n = 4; } catch { }
    if (n) { addXp(killer, n); killer.onScreenDisplay.setActionBar(`§e+${n} опыта`); }
  }
  onBossDeath(d);
});

world.afterEvents.playerSpawn.subscribe((ev) => {
  const p = ev.player;
  applyLevelBuffs(p);
  if (!ev.initialSpawn || p.hasTag("skt_kit")) return;
  try {
    const c = p.getComponent("minecraft:inventory").container;
    c.addItem(new ItemStack("skt:bronze_blade", 1));
    c.addItem(new ItemStack("skt:tower_key", 1));
    p.addTag("skt_kit");
    p.sendMessage("§6Клинки Небесной Башни.§f Используй клинок — мечевой навык, с приседанием — сменить навык. Ключ Башни — воздвигнуть Небесную Башню.");
  } catch { }
});

// ---------------------------------------------------------------------
//  Небесная Башня
// ---------------------------------------------------------------------
const FLOORS = [
  { boss: "skt:boar_king", minions: "skt:boar", n: 3, name: "Король Вепрей", floor: "minecraft:mossy_stone_bricks", wall: "minecraft:stone_bricks" },
  { boss: "skt:goblin_chief", minions: "skt:goblin", n: 4, name: "Вождь Гоблинов", floor: "minecraft:polished_andesite", wall: "minecraft:cracked_stone_bricks" },
  { boss: "skt:bone_lord", minions: "skt:bone_knight", n: 4, name: "Костяной Владыка", floor: "minecraft:polished_blackstone", wall: "minecraft:deepslate_bricks" },
];
const R = 12, FH = 10;
let T = null, build = null;
const loadT = () => { try { T = JSON.parse(world.getDynamicProperty("skt:tower") || "null"); } catch { T = null; } };
const saveT = () => { try { world.setDynamicProperty("skt:tower", JSON.stringify(T)); } catch { } };
const dim = () => world.getDimension("overworld");
const floorY = (k) => T.o.y + k * FH;
const padPos = (k) => ({ x: T.o.x + R - 3, y: floorY(k) + 1, z: T.o.z + R - 3 });
const entryPos = (k) => ({ x: T.o.x + 0.5, y: floorY(k) + 1, z: T.o.z - R + 3.5 });
function inside(l) { return T && T.built && Math.abs(l.x - T.o.x) < R && Math.abs(l.z - T.o.z) < R && l.y >= T.o.y && l.y < T.o.y + FLOORS.length * FH + 1; }
const floorOf = (l) => fl((l.y - T.o.y) / FH);

async function towerMenu(p) {
  if (!T) loadT();
  const f = new ActionFormData().title("§6Небесная Башня");
  if (!T) {
    f.body("Башня ещё не воздвигнута.\n\nОна появится в 20 блоках перед тобой: 3 этажа-арены, на каждом свой страж.\n§7Займёт участок 25×25 и высоту 31 блок.").button("§6Воздвигнуть башню").button("Закрыть");
    const r = await f.show(p).catch(() => null);
    if (r && !r.canceled && r.selection === 0) startBuild(p);
    return;
  }
  const st = FLOORS.map((fl_, k) => `Этаж ${k + 1}: ${fl_.name} — ${T.cleared[k] ? "§aпобеждён" : "§cждёт"}§r`).join("\n");
  f.body(`${st}\n\n${T.built ? "" : "§eБашня строится...§r\n"}Встань на §dсветящуюся плиту§r в углу пройденного этажа, чтобы подняться выше.`)
    .button("Перенестись ко входу").button("Закрыть");
  const r = await f.show(p).catch(() => null);
  if (r && !r.canceled && r.selection === 0 && T.built) p.teleport({ x: T.o.x + 0.5, y: T.o.y + 1, z: T.o.z - R - 2 });
}

function startBuild(p) {
  const v = view(p);
  const cx = fl(p.location.x + v.x * 20), cz = fl(p.location.z + v.z * 20);
  let gy = fl(p.location.y) - 1;
  try { const b = dim().getTopmostBlock({ x: cx, z: cz }); if (b) gy = b.y; } catch { }
  T = { o: { x: cx, y: gy, z: cz }, cleared: FLOORS.map(() => false), built: false };
  saveT();
  const jobs = [];
  const H = FLOORS.length * FH;
  for (let y = 0; y <= H; y++) jobs.push(y);
  build = { jobs, i: 0 };
  p.sendMessage("§6Небесная Башня поднимается...");
}
function buildTick() {
  if (!build) return;
  const d = dim(), t0 = Date.now();
  while (build.i < build.jobs.length && Date.now() - t0 < 30) {
    const y = build.jobs[build.i++];
    const k = Math.min(FLOORS.length - 1, fl(y / FH)), F = FLOORS[k], wy = T.o.y + y, local = y % FH;
    for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
      const edge = Math.abs(dx) === R || Math.abs(dz) === R;
      let id;
      if (local === 0 || y === FLOORS.length * FH) id = (dx % 6 === 0 && dz % 6 === 0 && !edge) ? "minecraft:sea_lantern" : F.floor;
      else if (edge) id = (Math.abs(dx) === R && Math.abs(dz) === R) ? "minecraft:chiseled_stone_bricks" : (local === 5 && (dx % 4 === 0 || dz % 4 === 0)) ? "minecraft:glass" : F.wall;
      else id = "minecraft:air";
      if (k === 0 && dz === -R && Math.abs(dx) <= 1 && local >= 1 && local <= 3) id = "minecraft:air"; // вход
      try { d.getBlock({ x: T.o.x + dx, y: wy, z: T.o.z + dz })?.setType(id); } catch { }
    }
  }
  for (const p of world.getAllPlayers()) p.onScreenDisplay.setActionBar(`§6Башня: ${fl(build.i / build.jobs.length * 100)}%`);
  if (build.i >= build.jobs.length) {
    build = null;
    for (let k = 0; k < FLOORS.length; k++) setPad(k, false);
    T.built = true; saveT();
    world.sendMessage("§6Небесная Башня воздвигнута!§f Войди и сразись со стражем первого этажа.");
  }
}
function setPad(k, on) {
  const p = padPos(k);
  for (let dx = 0; dx < 2; dx++) for (let dz = 0; dz < 2; dz++)
    try { dim().getBlock({ x: p.x + dx, y: p.y - 1, z: p.z + dz })?.setType(on ? "minecraft:crying_obsidian" : "minecraft:obsidian"); } catch { }
}

function towerTick() {
  if (!T) loadT();
  if (!T || !T.built) return;
  const d = dim();
  for (const p of world.getAllPlayers()) {
    if (!inside(p.location)) continue;
    const k = floorOf(p.location);
    if (k < 0 || k >= FLOORS.length) continue;
    const F = FLOORS[k];
    const c = { x: T.o.x + 0.5, y: floorY(k) + 1, z: T.o.z + 0.5 };
    // пробуждение стража
    if (!T.cleared[k]) {
      const alive = d.getEntities({ type: F.boss, location: c, maxDistance: 20 }).length;
      if (!alive && !T["wait" + k]) {
        T["wait" + k] = system.currentTick + 60;
        p.onScreenDisplay.setTitle(`§cЭтаж ${k + 1}`, { subtitle: `§f${F.name} пробуждается...`, fadeInDuration: 5, stayDuration: 40, fadeOutDuration: 10 });
      }
      if (!alive && T["wait" + k] && system.currentTick >= T["wait" + k]) {
        delete T["wait" + k];
        try {
          const b = d.spawnEntity(F.boss, { x: c.x, y: c.y, z: c.z + 4 });
          b.addTag("skt_floor_" + k);
          for (let i = 0; i < F.n; i++) d.spawnEntity(F.minions, { x: c.x + Math.cos(i * 2) * 6, y: c.y, z: c.z + Math.sin(i * 2) * 6 });
          snd(p, "mob.wither.spawn");
        } catch { }
      }
    }
    // плита подъёма
    const pp = padPos(k);
    if (T.cleared[k] && p.location.x >= pp.x && p.location.x < pp.x + 2 && p.location.z >= pp.z && p.location.z < pp.z + 2 && p.location.y - pp.y < 1.2) {
      if (k + 1 < FLOORS.length) { p.teleport(entryPos(k + 1)); p.sendMessage(`§6Этаж ${k + 2}: ${FLOORS[k + 1].name}`); }
      else { p.teleport({ x: T.o.x + 0.5, y: T.o.y + FLOORS.length * FH + 1, z: T.o.z + 0.5 }); p.sendMessage("§6Ты на вершине Небесной Башни."); }
    }
  }
}
function onBossDeath(e) {
  if (!T) loadT();
  if (!T) return;
  let k = -1;
  try { for (let i = 0; i < FLOORS.length; i++) if (e.hasTag("skt_floor_" + i)) k = i; } catch { }
  if (k < 0 || T.cleared[k]) return;
  T.cleared[k] = true; saveT();
  setPad(k, true);
  world.sendMessage(`§6Этаж ${k + 1} пройден!§f ${FLOORS[k].name} повержен. В углу зала засветилась плита подъёма.`);
  if (k === FLOORS.length - 1) {
    try { dim().spawnItem(new ItemStack("skt:dawn_blade", 1), e.location); } catch { }
    world.sendMessage("§6§lНебесная Башня покорена!§r§f Страж оставил легендарный Клинок Зари.");
  }
}

system.runInterval(() => { try { buildTick(); } catch (e) { console.warn("skt build " + e); } }, 1);
system.runInterval(() => { try { towerTick(); } catch (e) { console.warn("skt tower " + e); } }, 10);
