// =====================================================================
//  Флактлайт: искусственные души с нуля.
//  Точка входа: циклы, события мира, кристаллы.
// =====================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { Z, set, fromReal, inside, T } from "./grid.js";
import { M, hooks, front, first } from "./soul.js";
import * as Store from "./store.js";
import { RT, tick, toGrid, releaseFrom, extractTo, upgradeLaws, SOUL, wanderers } from "./live.js";
import { SK, fertility, cyclePhase, GOD_ID } from "./soul.js";
import { mainMenu, soulMenu, jumpReport } from "./ui.js";
import { translate, sounds, wordsToSounds } from "./lang.js";

let loaded = false, lastChat = 0;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

hooks.onChronicle = (text, loud) => { if (loud && !RT.jump) world.sendMessage("§b[Летопись] §f" + text); };
hooks.onJumpDone = (j) => system.run(() => jumpReport(j));

// Речь душ: переводим их звуки по наблюдаемым значениям и пишем в чат, если рядом есть игрок
hooks.onUtter = (s, utt) => {
  if (RT.jump || !Store.UI.chatSpeech || RT.tick - lastChat < 40) return;
  const r = RT.ents.get(s.id);
  if (!r || !world.getAllPlayers().some((p) => dist(p.location, r.e.location) < 24)) return;
  const t = translate(utt);
  if (!t) return;
  lastChat = RT.tick;
  const [fx, , fz] = front(s);
  const to = [...M.souls.values()].find((o) => o !== s && o.x === fx && o.z === fz);
  world.sendMessage(`§e${s.name}${to ? `§7 → ${to.name}` : ""}§f: ${t} §8«${sounds(utt)}»`);
};

// Душа ударила Бога (игрока)
hooks.wanderers = wanderers;

// =====================================================================
//  Разум жены через внешний ИИ (программа-мост bridge.js в Termux).
//  Мост читает её состояние из тега на её теле и присылает слова и решения
//  командой /scriptevent fl:wife {"say":"...","do":"follow"}.
//  Тело, голод, усталость, умения — по-прежнему из аддона.
// =====================================================================
const wifeSoul = () => (M.god?.spouse != null ? M.souls.get(M.god.spouse) : null);
const wifeEnt = (w) => w && RT.ents.get(w.id)?.e;
const lvl = (v) => (v < 0.25 ? 0 : v < 0.5 ? 1 : v < 0.75 ? 2 : 3);
function wifeContext() {
  const w = wifeSoul(), e = wifeEnt(w);
  if (!w || !e?.isValid) return;
  const p = world.getAllPlayers()[0];
  let near = 99;
  if (p) { const g = toGrid(p.location); near = Math.abs(g.x - w.x) + Math.abs(g.z - w.z); }
  const kids = w.kids.filter((k) => M.souls.has(k)).length;
  const preg = w.preg ? Math.max(1, Math.round((Z.step - (w.preg.start ?? Z.step)) / 200)) : 0; // месяцы
  const night = Z.realNight ? 1 : 0;
  const ctx = ["flctx", `n=${w.name}`, `age=${Math.floor(w.age)}`, `hun=${lvl(w.hunger)}`, `fat=${lvl(w.fatigue)}`, `hp=${Math.round(w.hp)}`,
    `preg=${preg}`, `kids=${kids}`, `near=${near}`, `night=${night}`, `task=${w.task ? w.task.k : -1}`, `mood=${w.mood.toFixed(2)}`,
    `fert=${fertility(w) > 0 ? 1 : 0}`, `home=${w.home ? 1 : 0}`, `y=${Math.floor(M.year)}`,
    `tr=${["fear", "cur", "soc", "emp", "agr", "att", "lib", "dil"].map((k) => Math.round((w.ge[k] ?? 0.5) * 9)).join("")}`].join("|");
  try { for (const t of e.getTags()) if (t.startsWith("flctx|")) e.removeTag(t); e.addTag(ctx); e.addTag("fl_wife"); } catch { }
}
const DO = { follow: SK.FOLLOW, come: SK.FOLLOW, eat: SK.EAT, sleep: SK.SLEEP, forage: SK.FORAGE, hunt: SK.HUNT, build: SK.BUILD, chop: SK.CHOP, mine: SK.MINE, craft: SK.CRAFT, farm: SK.FARM, explore: SK.EXPLORE, family: SK.SOCIAL, flee: SK.FLEE, fight: SK.FIGHT };
function wifeAct(msg) {
  const w = wifeSoul();
  if (!w) return;
  let d;
  try { d = JSON.parse(msg); } catch { d = { say: msg }; }
  if (d.say) {
    const text = String(d.say).slice(0, 300);
    w.th = text.slice(0, 60);
    w.remember(`Я сказала Вождю: «${text.slice(0, 80)}»`);
    world.sendMessage(`§d<${w.name}>§f ${text}`);
  }
  if (d.do === "stay") { w.task = { k: SK.SLEEP, t: 0, done: false, stay: true }; w.hold = 200; }
  else if (d.do && DO[d.do] !== undefined) w.task = { k: DO[d.do], t: 0, done: false, ordered: true };
  if (d.remember) w.remember(String(d.remember).slice(0, 80));
}
system.runInterval(() => { try { wifeContext(); } catch { } }, 40);
let lastSay = { t: "", tick: 0 };

hooks.onHitGod = (s, god, dmg) => {
  const r = RT.ents.get(s.id);
  try { god.p.applyDamage(Math.max(1, dmg * 0.5), r ? { cause: "entityAttack", damagingEntity: r.e } : { cause: "entityAttack" }); } catch { }
};
// Человек убил настоящее животное — забирает добычу, как игрок
const LOOT = { "minecraft:cow": [["meat", 2], ["hide", 1]], "minecraft:mooshroom": [["meat", 2], ["hide", 1]], "minecraft:pig": [["meat", 2]], "minecraft:sheep": [["meat", 1], ["hide", 1]], "minecraft:goat": [["meat", 1], ["hide", 1]], "minecraft:chicken": [["meat", 1]], "minecraft:rabbit": [["meat", 1], ["hide", 1]] };
world.afterEvents.entityDie.subscribe((ev) => {
  const k = ev.damageSource?.damagingEntity;
  if (k?.typeId !== SOUL) return;
  const s = M.souls.get(k.getDynamicProperty("fl3:id"));
  if (!s) return;
  const t = ev.deadEntity?.typeId;
  for (const [item, n] of LOOT[t] || []) s.give(item, n);
  if (LOOT[t]) { s.stats.beasts++; first("hunt", `${s.name} добыл зверя и мясо.`); }
  else { s.stats.shades++; first("monster", `${s.name} убил чудовище.`); }
});
// Душа ударила настоящего моба
hooks.onHitMob = (s, mob, dmg) => {
  const r = RT.ents.get(s.id);
  try { mob.e.applyDamage(dmg * 1.5, r ? { cause: "entityAttack", damagingEntity: r.e } : { cause: "entityAttack" }); } catch { }
};
hooks.onCommand = (s, c, words) => {
  if (c.id === "call") {
    if (RT.jump) M.events.push(`${s.name}: «${words}»`);
    else world.sendMessage(`§d[Зов из мира душ] §f${s.name}: «${words}»`);
    M.flags.contact = (M.flags.contact || 0) + 1;
  }
  if (c.id === "world") {
    M.flags.hacked = (M.flags.hacked || 0) + 1;
    try {
      world.getDimension("overworld").setWeather(["Clear", "Rain", "Thunder"][Math.floor(Math.random() * 3)]);
      world.setTimeOfDay(Math.floor(Math.random() * 24000));
    } catch { }
    if (!RT.jump) world.sendMessage(`§c[Взлом мира] §f${s.name} произнёс «${words}» — и мир снаружи изменился.`);
  }
};

system.runInterval(() => {
  try {
    if (!loaded) { loaded = true; if (Store.loadAll()) upgradeLaws(); }
    tick();
  } catch (e) { console.warn("fl: " + e + "\n" + (e?.stack || "")); }
}, 1);

// --- Вождь говорит в обычном чате: люди рядом (до 16 блоков) слышат его голос ---
function godSpeaks(p, text) {
  if (!Z.ready || !M.syl.length || !text || text.startsWith("/")) return;
  if (lastSay.t === text && system.currentTick - lastSay.tick < 60) return;
  lastSay = { t: text, tick: system.currentTick };
  const syms = wordsToSounds(text);
  if (!syms.length) return;
  const g = toGrid(p.location);
  let n = 0;
  for (const s of M.souls.values()) {
    if (s.isInfant() || Math.abs(s.x - g.x) + Math.abs(s.z - g.z) > 16 || Math.abs(s.y - g.y) > 8) continue;
    s.readQ = syms.slice(); s.heardFrom = -1;
    s.rAcc += 0.15 * s.ge.cur + 0.1 * s.ge.soc;
    s.th = `Вождь говорит: «${sounds(syms)}»`;
    n++;
  }
  system.run(() => { try { p.onScreenDisplay.setActionBar(n ? `§6Тебя услышали: ${n} §8«${sounds(syms)}»` : "§7Рядом никого нет"); } catch { } });
}
let chatHooked = false;
for (const ev of [world.afterEvents?.chatSend, world.beforeEvents?.chatSend]) {
  if (chatHooked || !ev?.subscribe) continue;
  try { ev.subscribe((e) => godSpeaks(e.sender, e.message)); chatHooked = true; } catch { }
}
// Нажал на человека → «Поговорить»: сказать что-то (поле ввода) или открыть его разум
const lastOpen = new Map();
const busy = (p) => { const t = system.currentTick; if ((lastOpen.get(p.id) || -99) > t - 10) return true; lastOpen.set(p.id, t); return false; };
async function talkMenu(p, s) {
  const r = await new ActionFormData().title(`§1${s.royal ? "§6" : ""}${s.name}`).body(`«${s.th}»`)
    .button("§6Сказать...").button("Разум и действия").button("Закрыть").show(p).catch(() => null);
  if (!r || r.canceled) return;
  if (r.selection === 0) {
    const m = await new ModalFormData().title("Сказать людям рядом").textField("Твои слова услышат все люди в 16 блоках", "Привет").show(p).catch(() => null);
    if (m && !m.canceled && m.formValues?.[0]) godSpeaks(p, String(m.formValues[0]));
  } else if (r.selection === 1) soulMenu(p, s);
}
world.afterEvents.playerInteractWithEntity.subscribe((ev) => {
  if (ev.target?.typeId !== SOUL) return;
  const s = M.souls.get(ev.target.getDynamicProperty("fl3:id"));
  if (s && !busy(ev.player)) system.run(() => talkMenu(ev.player, s));
});
// Кристалл при нажатии на блок (на телефоне это частый случай) — тоже открывает меню
world.afterEvents.playerInteractWithBlock?.subscribe((ev) => {
  if (ev.itemStack?.typeId !== "fl:observer_crystal" || busy(ev.player)) return;
  system.run(() => mainMenu(ev.player));
});
// Если версия игры не отдаёт чат скриптам — та же речь через /scriptevent fl:say текст
system.afterEvents.scriptEventReceive.subscribe((e) => {
  if (e.id === "fl:wife") { wifeAct(e.message); return; }
  if (e.id !== "fl:say") return;
  const p = e.sourceEntity?.typeId === "minecraft:player" ? e.sourceEntity : world.getAllPlayers()[0];
  if (!p || (lastSay.t === e.message && system.currentTick - lastSay.tick < 60)) return;
  lastSay = { t: e.message, tick: system.currentTick };
  godSpeaks(p, e.message);
});

// --- игрок меняет блоки в мире душ ---
function inZone(l) { if (!Z.ready) return null; const g = toGrid(l); return inside(g.x, g.y, g.z) ? g : null; }
world.afterEvents.playerBreakBlock.subscribe((ev) => { const g = inZone(ev.block.location); if (g) set(g.x, g.y, g.z, T.AIR, true); });
world.afterEvents.playerPlaceBlock.subscribe((ev) => { const g = inZone(ev.block.location); if (g) set(g.x, g.y, g.z, fromReal(ev.block.typeId), true); });

// --- кто-то ранил тело души: Бог, чудовище, стрела... ---
world.afterEvents.entityHurt.subscribe((ev) => {
  const e = ev.hurtEntity;
  if (e?.typeId !== SOUL) return;
  const sid = e.getDynamicProperty("fl3:id");
  const s = M.souls.get(sid);
  try { e.getComponent("minecraft:health").resetToMaxValue(); } catch { }
  if (!s) return;
  const by = ev.damageSource?.damagingEntity;
  if (by?.typeId === SOUL) return; // удары душ друг другу уже посчитаны в их мире
  const isGod = by?.typeId === "minecraft:player";
  const cause = isGod ? "observer" : by ? "monster" : "unknown";
  s.hurt(ev.damage, null, cause);
  s.lastAttacker = isGod ? "god" : by ? "monster" : null;
  s.th = isGod ? "Бог ударил меня!" : by ? "Чудовище напало!" : "Больно!";
  s.remember(isGod ? "Меня ударил Бог." : by ? "На меня напало чудовище." : "Мне было больно.");
});

// --- кристаллы ---
world.afterEvents.itemUse.subscribe((ev) => {
  const p = ev.source, it = ev.itemStack;
  if (!it) return;
  if (it.typeId === "fl:observer_crystal") {
    if (busy(p)) return;
    system.run(() => { const looked = lookedSoul(p); if (looked) talkMenu(p, looked); else mainMenu(p); });
  } else if (it.typeId === "fl:memory_shard") {
    system.run(() => {
      const slot = p.selectedSlotIndex;
      const cur = p.getComponent("minecraft:inventory").container.getItem(slot);
      if (!cur) return;
      if (cur.getDynamicProperty("fl3:mind")) releaseFrom(p, cur, slot);
      else {
        const s = lookedSoul(p);
        if (s) { if (!extractTo(p, s)) p.sendMessage("§cНе получилось извлечь разум."); }
        else p.sendMessage("§7Посмотри на человека, чтобы извлечь его разум, или используй заполненный кристалл.");
      }
    });
  }
});
function lookedSoul(p) {
  try {
    const hit = p.getEntitiesFromViewDirection({ maxDistance: 12 }).map((h) => h.entity).find((x) => x.typeId === SOUL);
    return hit ? M.souls.get(hit.getDynamicProperty("fl3:id")) || null : null;
  } catch { return null; }
}

function lockedCrystal() {
  const it = new ItemStack("fl:observer_crystal", 1);
  try { it.lockMode = "inventory"; } catch { }
  try { it.keepOnDeath = true; } catch { }
  return it;
}
// Кристалл нельзя выбросить, и он не теряется при смерти. Старые (незакреплённые) — закрепляем.
function ensureCrystal(p) {
  try {
    const c = p.getComponent("minecraft:inventory").container;
    let has = false;
    for (let i = 0; i < c.size; i++) {
      const it = c.getItem(i);
      if (it?.typeId !== "fl:observer_crystal") continue;
      if (has) { c.setItem(i, undefined); continue; }
      has = true;
      if (it.lockMode !== "inventory" || !it.keepOnDeath) c.setItem(i, lockedCrystal());
    }
    if (!has) c.addItem(lockedCrystal());
  } catch { }
}
world.afterEvents.playerSpawn.subscribe((ev) => {
  const p = ev.player;
  ensureCrystal(p);
  if (!ev.initialSpawn || p.hasTag("fl3_kit")) return;
  try {
    const c = p.getComponent("minecraft:inventory").container;
    for (let i = 0; i < 3; i++) c.addItem(new ItemStack("fl:memory_shard", 1));
    p.addTag("fl3_kit");
    p.sendMessage(chatHooked
      ? "§bУ тебя Кристалл Наблюдателя (его нельзя выбросить).§f Говори с людьми прямо в чате или нажми на человека → «Поговорить»."
      : "§bУ тебя Кристалл Наблюдателя (его нельзя выбросить).§f Чтобы говорить с людьми, нажми на человека → «Поговорить» → «Сказать». (Эта версия игры не даёт аддонам читать чат.)");
  } catch { }
});
system.runInterval(() => { for (const p of world.getAllPlayers()) ensureCrystal(p); }, 200);
