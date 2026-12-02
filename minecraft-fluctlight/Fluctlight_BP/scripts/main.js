// =====================================================================
//  Флактлайт: искусственные души с нуля.
//  Точка входа: циклы, события мира, кристаллы.
// =====================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { Z, set, fromReal, inside, T, YEAR } from "./grid.js";
import { M, hooks, front, first, eatGift } from "./soul.js";
import * as Store from "./store.js";
import { RT, tick, toGrid, toWorld, releaseFrom, extractTo, upgradeLaws, SOUL, wanderers } from "./live.js";
import { SK, fertility, cyclePhase, GOD_ID, conceiveWithGod, chronicle, fixLooks } from "./soul.js";
import { mainMenu, soulMenu, jumpReport } from "./ui.js";
import { translate, sounds, wordsToSounds } from "./lang.js";
import { wifeReply, wifeConfront, wifeSnub } from "./wifetalk.js";
import { ACT } from "./soul.js";
import { rel, bump, status, TALK, talk, personalityType, moodWord, FLOWERS, relLines, isJealous, coldLevel } from "./relations.js";
import { gift, giftCat, giftName, giftHelp } from "./gifts.js";
import { AH, wifeOf, affairOptions, affairCandidate, isGodKin, callAlong, goAlone, wifeConsent, wifeIntimacy, scene, processGossip, rivalCheck } from "./affair.js";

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
  world.sendMessage(`§e${s.name}${to ? `§7 → ${to.name}` : ""}§f: ${t}`);
};

// Встреча двух людей: сердечки над головой и (не чаще раза в ~20 с, только рядом с игроком) строка в чат
let lastSocial = -1e9;
hooks.onSocial = (s, o, line, L) => {
  if (RT.jump) return;
  const r = RT.ents.get(s.id);
  if (!r) return;
  try {
    if (L && L.heart) for (let i = 0; i < 5; i++) world.getDimension("overworld").spawnParticle("minecraft:heart_particle", { x: r.e.location.x + (Math.random() - 0.5) * 0.8, y: r.e.location.y + 1.9 + Math.random() * 0.4, z: r.e.location.z + (Math.random() - 0.5) * 0.8 });
  } catch { }
  if (!Store.UI.chatSpeech || RT.tick - lastSocial < 400) return;
  if (!world.getAllPlayers().some((p) => dist(p.location, r.e.location) < 16)) return;
  lastSocial = RT.tick;
  world.sendMessage(`§e${s.name} §7→ §e${o.name}§f: ${line}`);
};
// Душа ударила Бога (игрока)
hooks.wanderers = wanderers;
hooks.onWarn = (text) => { if (!RT.jump) world.sendMessage(text); };
hooks.onHeirBorn = (c) => system.run(async () => {
  const p = world.getAllPlayers()[0];
  if (!p || RT.jump) return;
  const m = await new ModalFormData().title("§6Родился наследник").textField(`Дай имя ребёнку (${c.sex() === 0 ? "сын" : "дочь"})`, c.name, { defaultValue: c.name }).show(p).catch(() => null);
  const name = m && !m.canceled ? String(m.formValues?.[0] || "").trim().slice(0, 24) : "";
  if (name && ![...M.souls.values()].some((o) => o !== c && o.name === name)) {
    c.name = name;
    M.people[c.id] && (M.people[c.id].n = name);
    world.sendMessage(`§6Вождь назвал наследника: ${name}.`);
  }
});

// =====================================================================
//  Разум жены через внешний ИИ (программа-мост bridge.js в Termux).
//  Мост читает её состояние из тега на её теле и присылает слова и решения
//  командой /scriptevent fl:wife {"say":"...","do":"follow"}.
//  Тело, голод, усталость, умения — по-прежнему из аддона.
// =====================================================================
const wifeSoul = () => (M.god?.spouse != null ? M.souls.get(M.god.spouse) : null);
const wifeEnt = (w) => w && RT.ents.get(w.id)?.e;
const lvl = (v) => (v < 0.25 ? 0 : v < 0.5 ? 1 : v < 0.75 ? 2 : 3);
// Что муж делал с ней последним и недавние события (для разума жены; значения без запятых и «|»)
const lastDid = { what: "-", tick: 0 };
const recentEv = [];
function noteDid(what) {
  lastDid.what = what; lastDid.tick = system.currentTick;
  recentEv.push({ what, tick: system.currentTick });
  while (recentEv.length > 3) recentEv.shift();
}
const hourNow = () => { try { return Math.floor(((world.getTimeOfDay() / 1000) + 6) % 24); } catch { return 12; } }; // 0..23, 6 = рассвет
// Есть ли рядом настоящая кровать: расстояние в блоках или -1 (кэш на 10 с, чтобы не сканировать часто)
let bedCache = { tick: -9999, v: -1 };
function bedNear(w) {
  if (system.currentTick - bedCache.tick < 200) return bedCache.v;
  bedCache.tick = system.currentTick;
  let best = -1;
  try {
    const e = wifeEnt(w);
    if (e?.isValid) {
      const l = e.location, d = e.dimension;
      for (let dx = -8; dx <= 8; dx += 1) for (let dz = -8; dz <= 8; dz += 1) for (let dy = -2; dy <= 2; dy += 1) {
        const b = d.getBlock({ x: Math.floor(l.x) + dx, y: Math.floor(l.y) + dy, z: Math.floor(l.z) + dz });
        if (b && b.typeId.endsWith("_bed") || b?.typeId === "minecraft:bed") { const dd = Math.round(Math.hypot(dx, dz)); if (best < 0 || dd < best) best = dd; }
      }
    }
  } catch { }
  bedCache.v = best;
  return best;
}
// ревность жены: 0 — нет, 1 — подозревает, 2 — знает об измене, 3 — простила, но помнит
const jlOf = (w) => (w.knowsAffair ? (w.knowsAffair.forgiven ? 3 : 2) : (w.suspect || 0) >= 35 ? 1 : 0);
// что передаём офлайн-разговору жены о её чувствах
const relCtx = (w) => { const r = rel(w, GOD_ID); return { rel: { f: r.f, t: r.t, l: r.l, r: r.r }, knows: w.knowsAffair && !w.knowsAffair.forgiven ? w.knowsAffair.name : null, affN: w.affairN || 0, jealous: isJealous(w) }; };
// применить сдвиг чувств, который вернул разговор
const applyRelD = (w, d) => { if (d && typeof d === "object") bump(w, GOD_ID, { f: +d.f || 0, t: +d.t || 0, l: +d.l || 0, r: +d.r || 0 }); };
function wifeCtx(w) {
  const p = world.getAllPlayers()[0];
  let near = 99;
  if (p) { const g = toGrid(p.location); near = Math.abs(g.x - w.x) + Math.abs(g.z - w.z); }
  const kids = w.kids.filter((k) => M.souls.has(k)).length;
  const preg = w.preg ? Math.max(1, Math.round((Z.step - (w.preg.start ?? Z.step)) / 200)) : 0; // месяцы
  const night = Z.realNight ? 1 : 0;
  const ctx = ["flctx", `n=${w.name}`, `age=${Math.floor(w.age)}`, `hun=${lvl(w.hunger)}`, `fat=${lvl(w.fatigue)}`, `hp=${Math.round(w.hp)}`,
    `preg=${preg}`, `kids=${kids}`, `near=${near}`, `night=${night}`, `task=${w.task ? w.task.k : -1}`, `mood=${w.mood.toFixed(2)}`,
    `fert=${fertility(w) > 0 ? 1 : 0}`, `home=${w.home ? 1 : 0}`, `y=${Math.floor(M.year)}`,
    `lv=${Math.round(rel(w, GOD_ID).l)}`, `tg=${Math.round(rel(w, GOD_ID).t)}`, `rs=${Math.round(rel(w, GOD_ID).r)}`,
    `tr=${["fear", "cur", "soc", "emp", "agr", "att", "lib", "dil"].map((k) => Math.round((w.ge[k] ?? 0.5) * 9)).join("")}`,
    `jl=${jlOf(w)}`, `oth=${(w.knowsAffair?.name || "-").replace(/[|,;:=]/g, "")}`, `aff=${w.affairN || 0}`,
    `ord=${w.order ? (w.order.stay ? "stay" : w.order.k === SK.FOLLOW ? "follow" : w.order.k === SK.SLEEP ? "sleep" : w.order.k === SK.SOCIAL ? "family" : "other") : "none"}`,
    `hr=${hourNow()}`, `bed=${bedNear(w)}`, `last=${lastDid.what}`, `ago=${lastDid.what === "-" ? 0 : Math.round((system.currentTick - lastDid.tick) / 20)}`,
    `ev=${recentEv.map((x) => `${x.what}:${Math.round((system.currentTick - x.tick) / 20)}`).join(";") || "-"}`].join("|");
  return { ctx, near };
}
function wifeContext() {
  const w = wifeSoul(), e = wifeEnt(w);
  if (!w || !e?.isValid) return;
  const { ctx } = wifeCtx(w);
  try { for (const t of e.getTags()) if (t.startsWith("flctx|")) e.removeTag(t); e.addTag(ctx); e.addTag("fl_wife"); } catch { }
}
const DO = { follow: SK.FOLLOW, eat: SK.EAT, sleep: SK.SLEEP, forage: SK.FORAGE, hunt: SK.HUNT, build: SK.BUILD, chop: SK.CHOP, mine: SK.MINE, craft: SK.CRAFT, farm: SK.FARM, explore: SK.EXPLORE, family: SK.SOCIAL, flee: SK.FLEE, fight: SK.FIGHT };
// ---------------------------------------------------------------------
//  Нежность: объятия, поцелуи, слова любви. С ИИ жена отвечает своими словами,
//  без него — своими тёплыми фразами.
// ---------------------------------------------------------------------
let lastLine = "", lastWifeSay = -9999;
// не повторять ту же фразу подряд
const pick = (a) => { const b = a.length > 1 ? a.filter((x) => x !== lastLine) : a; return b[Math.floor(Math.random() * b.length)]; };
const LOVE = {
  hug: ["Обними меня крепче, любимый...", "Так тепло с тобой.", "Не отпускай меня, родной.", "Я так соскучилась по тебе."],
  kiss: ["Милый...", "Ещё раз, любимый.", "Ты сегодня такой нежный.", "Ох... я покраснела."],
  love: ["И я тебя люблю, родной. Больше всего на свете.", "Я твоя, любимый. Навсегда.", "Ты — всё, что у меня есть.", "Когда ты рядом, мне ничего не страшно."],
  idle: ["Любимый, ты здесь... Хорошо.", "Посиди со мной немного, родной.", "Я думала о тебе весь день.", "Милый, ты не голоден?"],
};
const SITU = (w) => w.preg ? ["Малыш толкается, слышишь, любимый?", "Скоро нас будет больше, родной."] : w.hunger > 0.7 ? ["Любимый, я так хочу есть...", "Найдём что-нибудь поесть, милый?"] : Z.realNight ? ["Темно... Побудь рядом, родной.", "Пойдём домой, любимый, ночь."] : w.fatigue > 0.7 ? ["Я так устала, милый...", "Отдохнём вместе?"] : null;
const ASK = { hug: "обними меня", kiss: "поцелуй меня", love: "я тебя люблю" };
function affection(p, s, act) {
  const what = { hug: "обнял тебя", kiss: "поцеловал тебя", love: "сказал тебе: «Я люблю тебя»" }[act];
  const heartsAt = () => { try { const e = RT.ents.get(s.id)?.e; if (e) for (let i = 0; i < 3; i++) p.dimension.spawnParticle("minecraft:heart_particle", { x: e.location.x + (Math.random() - 0.5), y: e.location.y + 2, z: e.location.z + (Math.random() - 0.5) }); } catch { } };
  const r = rel(s, GOD_ID);
  if (s.wife) {
    noteDid(act);
    // принимает ли она ласку сейчас — зависит от обиды, любви и того, знает ли она об измене
    const cl = coldLevel(s);
    const ok = act === "love" ? cl < 2 : !(cl >= 2 || (cl === 1 && Math.random() < 0.5) || r.l < 12);
    if (!ok) {
      const ans = wifeReply(s, ASK[act], { night: Z.realNight, kids: 0, task: "", ...relCtx(s) });
      s.mood = Math.max(-1, s.mood - 0.03);
      speakWife(`(${M.god?.name || "Вождь"} хотел ${{ hug: "обнять", kiss: "поцеловать", love: "сказать, что любит" }[act]} тебя, но ты не в настроении: обида ${Math.round(r.r)}. Откажи, как подсказывает сердце.)`, () => ({ say: ans.say, do: "none" }));
      return;
    }
    heartsAt();
    bump(s, GOD_ID, { l: act === "love" ? 3 : 2, f: 1, r: -1.5 });
    s.rAcc += 0.5 * (s.ge.att ?? 0.5) + 0.3 * (s.ge.lib ?? 0.5);
    s.mood = Math.min(1, s.mood + 0.05);
    speakWife(`(${M.god?.name || "Вождь"} ${what}.)`, () => ({ say: pick(LOVE[act]) }));
    return;
  }
  heartsAt();
  const sad = r.r >= 40;
  if (!sad) { bump(s, GOD_ID, { l: act === "love" ? 5 : 3, f: 1 }); s.rAcc += 0.5 * (s.ge.att ?? 0.5) + 0.3 * (s.ge.lib ?? 0.5); s.mood = Math.min(1, s.mood + 0.05); }
  else bump(s, GOD_ID, { t: -2 });
  const line = sad ? pick(["Не трогай меня.", "Убери руки.", "Мне это неприятно."]) : pick(r.l >= 50 ? LOVE[act] : ["Ой... это неожиданно.", "Ты чего?..", "Я не знаю, что сказать..."]);
  s.th = line;
  world.sendMessage(`§e<${s.name}>§f ${line}`);
  // чужая женщина: ласка Вождя на виду у людей — повод для разговоров (и жена может увидеть)
  if (!sad && affairCandidate(s) && (act === "kiss" || act === "hug")) scene(s, act);
}
// Ночью жена ложится спать. Детей сама собой не бывает: только «Остаться наедине»
system.runInterval(() => {
  const w = wifeSoul(), p = world.getAllPlayers()[0];
  // наступила ночь — жена бросает дела и ложится
  if (w && Z.ready && Z.realNight && !w.order && w.task && w.task.k !== SK.SLEEP && w.task.k !== SK.FLEE && w.task.k !== SK.FIGHT && w.hunger < 0.7) w.task.done = true;
}, 100);
// ---------------------------------------------------------------------
//  «Остаться наедине»: согласие по отношениям, путь к кровати, экран темнеет, тёплые слова.
//  Подробностей нет. Зачатие — только здесь.
// ---------------------------------------------------------------------
let INT = null; // { id, t0 }
const hearts = (s, n = 8) => { try { const e = RT.ents.get(s.id)?.e; if (e) for (let i = 0; i < n; i++) e.dimension.spawnParticle("minecraft:heart_particle", { x: e.location.x + (Math.random() - 0.5) * 0.9, y: e.location.y + 1.6 + Math.random() * 0.7, z: e.location.z + (Math.random() - 0.5) * 0.9 }); } catch { } };
const wsay = (w, line) => { w.th = line; lastLine = line; lastWifeSay = system.currentTick; world.sendMessage(`§d<${w.name}>§f ${line}`); };
function fadeOut(p) { try { p.runCommand("camera @s fade time 0.6 2 0.8 color 0 0 0"); } catch { } }
// затемнение, сердечки, после — действие done() и тёплая фраза
function fadeScene(p, s, done, after) {
  fadeOut(p); hearts(s, 5);
  system.runTimeout(() => { let r = null; try { r = done && done(); } catch { } hearts(s, 10); system.runTimeout(() => { const l = after ? (typeof after === "function" ? after(r) : after) : (r && r.say); if (l) { if (s.wife) wsay(s, l); else { s.th = l; world.sendMessage(`§e<${s.name}>§f ${l}`); } } }, 60); }, 30);
}
function requestIntimacy(p, w, quiet = false) {
  if (!w || !w.wife) return false;
  if (INT) { p.sendMessage?.("§7Вы уже уединяетесь."); return false; }
  const c = wifeConsent(w);
  if (!c.ok) { wsay(w, c.say); w.mood = Math.max(-1, w.mood - 0.02); return false; }
  if (!quiet) wsay(w, c.say);
  INT = { id: w.id, t0: system.currentTick };
  doAction(w, "bed");
  return true;
}
system.runInterval(() => {
  if (!INT) return;
  const w = wifeSoul(), p = world.getAllPlayers()[0];
  if (!w || w.id !== INT.id || !p) { INT = null; return; }
  const el = system.currentTick - INT.t0, g = toGrid(p.location), near = Math.abs(g.x - w.x) + Math.abs(g.z - w.z);
  if (el > 1500) { INT = null; wsay(w, "Ты куда пропал, любимый?.."); doAction(w, "stand"); return; }
  if (!(w.pose === 2 || el > 400) || near > 6) return;
  INT = null;
  fadeScene(p, w, () => wifeIntimacy(w), (r) => { doAction(w, "stand"); return r.say; });
}, 10);
hooks.intimate = (p, s) => { requestIntimacy(p, s); };
// Без ИИ жена говорит сама — тёплыми фразами о том, что чувствует
system.runInterval(() => {
  const w = wifeSoul();
  if (!w || aiUsable() || Math.random() > 0.35 || system.currentTick - lastWifeSay < 1200) return; // не встревать, пока разговариваете
  const p = world.getAllPlayers()[0];
  if (!p) return;
  const g = toGrid(p.location);
  if (Math.abs(g.x - w.x) + Math.abs(g.z - w.z) > 8) return;
  const line = pick(SITU(w) || LOVE.idle);
  w.th = line;
  world.sendMessage(`§d<${w.name}>§f ${line}`);
}, 1800);
// Проверка разума жены (ИИ): отвечает ли пакет «Разум жены (сервер)»
let pongAt = -1;
export function checkAI(p) {
  pongAt = -1;
  try { world.getDimension("overworld").runCommand("scriptevent fl:ping x"); } catch { }
  system.runTimeout(() => {
    if (pongAt >= 0 || M.flags.aiNoticeShown) return;
    M.flags.aiNoticeShown = true;
    (p || world).sendMessage("§e[Разум жены] Пакет ИИ не ответил. В одиночной игре это нормально: жена говорит встроенными словами. На сервере: включи в мире «Бета-API», а в config/default/permissions.json разреши \"@minecraft/server-net\".");
  }, 100);
}
hooks.checkAI = checkAI;
let autoChecked = false;
system.runInterval(() => { if (!autoChecked && Z.ready && world.getAllPlayers().length) { autoChecked = true; system.runTimeout(() => checkAI(null), 200); } }, 100);

// На своём сервере — спросить разум жены (пакет «Разум жены (сервер)»). Без него ничего не происходит.
// ИИ используется, только пока он действительно отвечает. Не ответил дважды — жена говорит сама,
// а ИИ пробуем снова через 5 минут. Каждый запрос к ИИ имеет запасной ответ: нет ответа за 7 с — говорит сама.
let netFails = 0, netFailAt = -99999, askSeq = 0, pendingAsk = 0, netWarned = false;
const aiUsable = () => M.flags.netSeen && (netFails < 2 || system.currentTick - netFailAt > 6000);
function speakWife(heard, local) {
  if (aiUsable() && askWife(heard)) {
    const id = ++askSeq; pendingAsk = id;
    system.runTimeout(() => {
      if (pendingAsk !== id) return; // ИИ успел
      pendingAsk = 0; netFails++; netFailAt = system.currentTick;
      if (netFails >= 2 && !netWarned) { netWarned = true; world.sendMessage("§7[Разум жены] ИИ не отвечает — она говорит сама. Проверка: Кристалл → Настройки → «Проверить разум жены»."); }
      const l = local(); if (l) wifeAct(JSON.stringify(l));
    }, 140);
    return;
  }
  const l = local(); if (l) system.runTimeout(() => wifeAct(JSON.stringify(l)), 20);
}
function askWife(heard) {
  const w = wifeSoul();
  if (!w) return false;
  const { ctx, near } = wifeCtx(w);
  if (near > 40 && !heard.toLowerCase().includes(w.name.toLowerCase())) return false;
  system.run(() => { try { world.getDimension("overworld").runCommand("scriptevent fl:ask " + JSON.stringify({ ctx, heard: heard.slice(0, 400) })); } catch { } });
  return true;
}
system.runInterval(() => {
  const w = wifeSoul();
  if (!w || !aiUsable() || Math.random() > 0.3) return;
  if (wifeCtx(w).near <= 8) askWife("(Муж рядом и молчит. Скажи ему что-нибудь, если хочется, — о том, что чувствуешь или видишь. Если не хочется — say пустая строка.)");
}, 2400);
// ---------------------------------------------------------------------
//  Действия жены: слова = дела. Контракт do: none follow stay come bed sleep kiss hug look sit stand eat forage hunt build chop mine craft farm explore family flee fight free
// ---------------------------------------------------------------------
const ACT_DO = new Set(["bed", "sit", "look", "come", "kiss", "hug"]);
// ближайшая настоящая кровать (любого цвета) в 24 блоках от жены; в сетке души кровать — T.FIXED, поэтому смотрим настоящие блоки
function findBed(w) {
  const e = wifeEnt(w), d = world.getDimension("overworld");
  const c = e?.isValid ? e.location : toWorld(w.x, w.y, w.z);
  const cx = Math.floor(c.x), cy = Math.floor(c.y), cz = Math.floor(c.z);
  let best = null, bd = 1e9;
  for (let dx = -24; dx <= 24; dx++) for (let dz = -24; dz <= 24; dz++) {
    const dd = dx * dx + dz * dz;
    if (dd >= bd) continue;
    for (let dy = -4; dy <= 5; dy++) {
      let id;
      try { id = d.getBlock({ x: cx + dx, y: cy + dy, z: cz + dz })?.typeId; } catch { }
      if (id && id.endsWith("bed")) { best = { wx: cx + dx + 0.5, wy: cy + dy + 0.5625, wz: cz + dz + 0.5, by: cy + dy }; bd = dd; break; }
    }
  }
  if (best) { try { bedLayout(d, best); } catch { } }
  return best;
}
// Раскладка кровати: клетка изголовья (head_piece_bit) и направление к ногам. Модель лежит ногами в точке-центре (pivot корня),
// голова в 2 блока позади → pivot = центр клетки изголовья + 1.5 блока в сторону ног; голова упирается в край подушки.
function bedLayout(d, b) {
  const bx = Math.floor(b.wx), bz = Math.floor(b.wz);
  const isBed = (x, z) => { try { return !!d.getBlock({ x, y: b.by, z })?.typeId?.endsWith("bed"); } catch { return false; } };
  const headBit = (x, z) => { try { return d.getBlock({ x, y: b.by, z }).permutation.getState("head_piece_bit") === true; } catch { return null; } };
  const N = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // direction: 0 юг(+z), 1 запад, 2 север, 3 восток
  let hx = bx, hz = bz, fx = null, fz = null;
  const mine = headBit(bx, bz);
  const nb = N.find(([dx, dz]) => isBed(bx + dx, bz + dz) && headBit(bx + dx, bz + dz) === !mine);
  if (nb && mine !== null) {
    const [ox, oz] = nb;
    if (mine) { fx = ox; fz = oz; } // это изголовье, сосед — ножной конец
    else { hx = bx + ox; hz = bz + oz; fx = -ox; fz = -oz; }
  } else {
    let dir = 0; try { dir = d.getBlock({ x: bx, y: b.by, z: bz }).permutation.getState("direction") | 0; } catch { }
    const v = N[dir & 3]; fx = -v[0]; fz = -v[1]; // голова смотрит по direction, ноги — обратно
  }
  b.hx = hx + 0.5; b.hz = hz + 0.5; b.fx = fx; b.fz = fz;
  b.yaw = Math.atan2(-fx, fz) * 180 / Math.PI; // yaw, при котором «вперёд» модели (−z геометрии) смотрит на ноги
  b.px = b.hx + 1.5 * fx; b.pz = b.hz + 1.5 * fz;
}
function doAction(w, what) {
  if (!what || what === "none") return;
  w.noBed = false;
  // позы и взгляд прежнего приказа не должны возвращаться
  if (w.order?.act || w.order?.stay) w.order = null;
  if (what === "stay") { w.task = { k: SK.SLEEP, t: 0, done: false, stay: true }; w.hold = 200; w.order = { k: SK.SLEEP, stay: true }; return; }
  if (what === "stand") { w.order = null; w.hold = 0; w.task = { k: SK.SLEEP, t: 0, done: true }; return; }
  if (what === "free") { w.order = null; w.hold = 0; if (w.task) w.task.done = true; return; }
  if (ACT_DO.has(what)) {
    const act = { type: what };
    if (what === "bed") {
      const b = findBed(w);
      if (b) Object.assign(act, b); else { w.noBed = true; act.wx = null; system.runTimeout(() => { w.noBed = false; }, 40); }
    }
    w.hold = 0;
    w.task = { k: SK.SLEEP, t: 0, done: false, ordered: true, act };
    // поза, взгляд и постель держатся, пока не скажешь «встань»/другой приказ
    if (what === "bed" || what === "sit" || what === "look") w.order = { k: SK.SLEEP, stay: true, act: { ...act } };
    return;
  }
  if (DO[what] !== undefined) {
    w.task = { k: DO[what], t: 0, done: false, ordered: true };
    // «за мной», «спать», «к детям» — держится, пока не отменишь; остальное — одно дело
    if ([SK.FOLLOW, SK.SLEEP, SK.SOCIAL].includes(DO[what])) w.order = { k: DO[what] }; // разовое дело приказ не отменяет
    w.hold = 0;
  }
}
// Объятие/поцелуй: сердечки, чуть теплеет в душе
hooks.onAct = (s, type) => {
  const e = RT.ents.get(s.id)?.e;
  s.mood = Math.min(1, s.mood + 0.05); s.rAcc += 0.5;
  if (type === "kiss" || type === "hug") bump(s, GOD_ID, { l: 2, f: 1 });
  try { if (e) for (let i = 0; i < 8; i++) world.getDimension("overworld").spawnParticle("minecraft:heart_particle", { x: e.location.x + (Math.random() - 0.5) * 0.8, y: e.location.y + 1.6 + Math.random() * 0.6, z: e.location.z + (Math.random() - 0.5) * 0.8 }); } catch { }
};
function wifeAct(msg) {
  const w = wifeSoul();
  if (!w) return;
  let d;
  try { d = JSON.parse(msg); } catch { d = { say: msg }; }
  if (!d || typeof d !== "object") d = { say: d == null ? "" : String(d) };
  if (d.src === "net") { M.flags.netSeen = true; pendingAsk = 0; netFails = 0; netWarned = false; }
  if (d.say && !(d.src !== "net" && String(d.say) === lastLine && system.currentTick - lastWifeSay < 200)) {
    const text = String(d.say).slice(0, 300);
    lastLine = text; lastWifeSay = system.currentTick;
    w.th = text.slice(0, 60);
    w.remember(`Я сказала Вождю: «${text.slice(0, 80)}»`);
    world.sendMessage(`§d<${w.name}>§f ${text}`);
  }
  if (d.intimate === true) {
    const p = world.getAllPlayers()[0];
    if (p && requestIntimacy(p, w, !!d.say)) { if (d.remember) w.remember(String(d.remember).slice(0, 80)); return; }
    if (d.do === "bed" || d.do === "kiss") d.do = "none";
  }
  doAction(w, d.do);
  if (d.remember) w.remember(String(d.remember).slice(0, 80));
  if (d.feel && typeof d.feel === "object") bump(w, GOD_ID, { f: +d.feel.f || 0, t: +d.feel.t || 0, l: +d.feel.l || 0, r: +d.feel.r || 0 });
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
    if (!loaded) { loaded = true; if (Store.loadAll()) { upgradeLaws(); try { fixLooks(); } catch { } } }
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
    s.th = s.wife ? `Он говорит: «${text.slice(0, 40)}»` : "Вождь что-то говорит...";
    n++;
  }
  system.run(() => { try { p.onScreenDisplay.setActionBar(n ? `§6Тебя услышали: ${n}` : "§7Рядом никого нет"); } catch { } });
  const w = wifeSoul();
  if (!w) return;
  const near = Math.abs(g.x - w.x) + Math.abs(g.z - w.z);
  if (near > 40 && !text.toLowerCase().includes(w.name.toLowerCase())) { system.run(() => { try { p.onScreenDisplay.setActionBar(`§7${w.name} далеко и не слышит тебя`); } catch { } }); return; }
  const r = wifeReply(w, text, { night: Z.realNight, kids: w.kids.filter((k) => M.souls.has(k)).length, task: w.task ? ACT[w.task.k] : "", ...relCtx(w) });
  applyRelD(w, r.relD);
  // одно ласковое обращение на фразу: «Иду, любимый. Хочу к тебе, любимый» → второе убираем
  if (r.say) { const seen = new Set(); r.say = r.say.replace(/,? ?(любимый|родной|милый|дорогой|солнце моё)([.!?,]?)/gi, (m, word, p) => { const k = word.toLowerCase(); if (seen.has(k)) return p; seen.add(k); return m; }).replace(/\s+([.!?,])/g, "$1"); }
  if (r.hurt) w.mood = Math.max(0, w.mood - 0.15);
  if (r.love) { w.mood = Math.min(1, w.mood + 0.05); try { const e = RT.ents.get(w.id)?.e; if (e) e.dimension.spawnParticle("minecraft:heart_particle", { x: e.location.x, y: e.location.y + 2, z: e.location.z }); } catch { } }
  if (r.heal) w.mood = Math.min(1, w.mood + 0.1);
  if (typeof r.mood === "number") w.mood = Math.max(-1, Math.min(1, w.mood + r.mood));
  if (r.child && !w.preg && coldLevel(w) < 1) w.wantChild = Z.step; // только желание: ребёнок бывает лишь после «Остаться наедине»
  // с ИИ — его ответ; если ИИ молчит — её собственный
  speakWife(`${M.god?.name || "Вождь"} говорит тебе: ${text}`, () => ({ say: r.say, do: r.do, remember: r.remember, intimate: !!r.intimate }));
}
// --- жена и другие женщины: сплетни, объяснения, внимание мужа ---
AH.notify = (text) => { if (!RT.jump) world.sendMessage(text); };
AH.confront = (w, info) => speakWife(`(Ты только что узнала: твой муж был с ${info.name} — ${info.how}. Ты потрясена, обижена и ревнуешь. Выскажи ему всё, что чувствуешь.)`, () => ({ say: wifeConfront(w, info), do: "free" }));
AH.snub = (w, o) => { const l = wifeSnub(w, o); w.th = l; if (!RT.jump) world.sendMessage(`§d<${w.name}>§f ${l}`); };
system.runInterval(() => {
  try {
    const w = wifeSoul(), p = world.getAllPlayers()[0];
    if (!w || !p || !Z.ready) return;
    processGossip(); rivalCheck();
    const g = toGrid(p.location), near = Math.abs(g.x - w.x) + Math.abs(g.z - w.z);
    if (near <= 10) w.attended = true;
    // она при нём и не обижена — тепло копится от внимания
    if (near <= 6 && !(w.knowsAffair && !w.knowsAffair.forgiven) && (Z.step % 240 < 60)) bump(w, GOD_ID, { f: 0.12, l: 0.08 });
    // узнала — но ещё не сказала: выскажет, когда он рядом
    if (w.confront && near <= 14) { const c = w.confront; w.confront = null; AH.confront(w, c); }
  } catch { }
}, 60);
let chatHooked = false;
for (const ev of [world.afterEvents?.chatSend, world.beforeEvents?.chatSend]) {
  if (chatHooked || !ev?.subscribe) continue;
  try { ev.subscribe((e) => godSpeaks(e.sender, e.message)); chatHooked = true; } catch { }
}
// Нажал на человека → «Поговорить»: сказать что-то (поле ввода) или открыть его разум
const lastOpen = new Map();
const busy = (p) => { const t = system.currentTick; if ((lastOpen.get(p.id) || -99) > t - 10) return true; lastOpen.set(p.id, t); return false; };
async function talkMenu(p, s) {
  const r = rel(s, GOD_ID);
  const held = (() => { try { return p.getComponent("minecraft:inventory").container.getItem(p.selectedSlotIndex); } catch { return null; } })();
  const preg = s.preg ? ` · беременна, ещё ~${Math.max(1, Math.round((s.preg.due - Z.step) / 200))} мес.` : "";
  const body = `«${s.th}»\n\n§7Отношения с тобой:§r ${status(s, GOD_ID)}\n§7Характер:§r ${personalityType(s)}   §7Настроение:§r ${moodWord(s)}${preg}\n` + relLines(s, GOD_ID);
  const kin = isGodKin(s), ao = affairOptions(s);
  const f = new ActionFormData().title(`§1${s.royal ? "§6" : ""}${s.name}`).body(body);
  const acts = [];
  const add = (label, id) => { f.button(label); acts.push(id); };
  add("§6Сказать...", "say");
  add("Поговорить о...", "talk");
  if (held && giftCat(held.typeId)) add(`Подарить: ${giftName(held.typeId)}`, "gift");
  add("Что можно подарить?", "giftinfo");
  if (s.wife || (!s.isChild() && !s.isInfant() && rel(s, GOD_ID).l >= 30)) { add("§dОбнять", "hug"); if (!kin) { add("§dПоцеловать", "kiss"); add("§dСказать «Я люблю тебя»", "love"); } }
  if (s.wife) add("§dОстаться наедине", "intimate");
  if (ao.call) add("§dПозвать её с собой", "callalong");
  if (ao.alone) add("§dОстаться с ней наедине", "alone");
  add("Иди за мной", "follow"); add("Жди здесь", "stay"); add("Иди спать", "sleep");
  add("Разум и действия", "mind");
  const res = await f.show(p).catch(() => null);
  if (!res || res.canceled) return;
  const act = acts[res.selection];
  if (act === "say") {
    const m = await new ModalFormData().title(`Сказать ${s.name}`).textField("Твои слова услышат все люди в 16 блоках", "Привет").show(p).catch(() => null);
    if (m && !m.canceled && m.formValues?.[0]) godSpeaks(p, String(m.formValues[0]));
  } else if (act === "talk") {
    const tf = new ActionFormData().title(`Поговорить с ${s.name}`).body(`§7${status(s, GOD_ID)}§r\n${relLines(s, GOD_ID)}`);
    const topics = TALK.filter((o) => !(o.romantic && kin));
    for (const o of topics) tf.button(o.ru);
    const t = await tf.show(p).catch(() => null);
    if (!t || t.canceled) return;
    const opt = topics[t.selection];
    if (s.wife && opt.id === "apologize") { godSpeaks(p, "Прости меня, я был неправ"); return; }
    if (s.wife) { speakWife(`${M.god?.name || "Вождь"} говорит тебе: ${opt.ru}`, () => ({ say: talk(s, opt) })); return; }
    const reply = talk(s, opt);
    s.th = reply;
    world.sendMessage(`§e<${s.name}>§f ${reply}`);
  } else if (act === "gift") {
    const inv = p.getComponent("minecraft:inventory").container, it = inv.getItem(p.selectedSlotIndex);
    if (!it) return;
    let reply;
    const gname = giftName(it.typeId);
    if (s.wife) noteDid("gift");
    if (it.typeId === "fl:herbal_tea") { s.contra = Z.step + 200 * 3; reply = s.wife && coldLevel(s) >= 2 ? "Отвар? Хорошо... Мне и правда сейчас не до детей." : "Горький... Выпью, раз ты просишь."; s.remember("Вождь дал мне травяной отвар."); bump(s, GOD_ID, { f: 1 }); }
    else {
      const g = gift(s, it.typeId);
      if (!g) return;
      reply = g.say;
      const n = it.typeId.replace("minecraft:", "");
      if (g.cat === "food" || g.cat === "sweet") {
        const inv2 = /bread/.test(n) ? "bread" : /apple/.test(n) ? "apple" : /berries/.test(n) ? "berries" : /^(beef|porkchop|chicken|mutton|rabbit|cod|salmon)$/.test(n) ? "meat" : /beef|porkchop|chicken|mutton|rabbit|cod|salmon/.test(n) ? "cooked_meat" : null;
        // голодная (>0.25) съедает подарок сразу, сытая — прячет в запас
        if (inv2 && s.hunger > 0.25) eatGift(s, inv2); else if (inv2) s.give(inv2, 1); else s.hunger = Math.max(0, s.hunger - (g.cat === "sweet" ? 0.1 : 0.2));
      }
      if (s.wife) s.remember(`Вождь подарил мне: ${gname}.`);
      // подарок другой женщине на виду: повод для слухов
      if (!s.wife && affairCandidate(s) && (g.cat === "jewel" || g.cat === "flower" || g.cat === "trinket")) scene(s, "gift");
    }
    if (it.amount > 1) { it.amount--; inv.setItem(p.selectedSlotIndex, it); } else inv.setItem(p.selectedSlotIndex, undefined);
    s.th = reply;
    world.sendMessage(`${s.wife ? "§d" : "§e"}<${s.name}>§f ${reply}`);
  } else if (act === "giftinfo") {
    await new ActionFormData().title("Подарки").body(giftHelp()).button("Назад").show(p).catch(() => null);
    return talkMenu(p, s);
  } else if (act === "callalong" || act === "alone") {
    const g = toGrid(p.location);
    if (Math.abs(g.x - s.x) + Math.abs(g.z - s.z) > (act === "alone" ? 4 : 10)) { p.sendMessage("§7Подойди к ней ближе."); return; }
    const res = act === "callalong" ? callAlong(s) : goAlone(s);
    world.sendMessage(`§e<${s.name}>§f ${res.say}`);
    if (act === "alone" && res.ok) fadeScene(p, s, null, null);
  } else if (act === "intimate") {
    const g = toGrid(p.location);
    if (Math.abs(g.x - s.x) + Math.abs(g.z - s.z) > 6) { p.sendMessage("§7Подойди к ней ближе."); return; }
    requestIntimacy(p, s);
  } else if (act === "follow" || act === "stay" || act === "sleep") {
    // слушается или нет — зависит от доверия, обиды и характера
    const kn = s.wife && s.knowsAffair && !s.knowsAffair.forgiven;
    const obey = r.t / 100 + 0.3 - r.r / 120 + (s.royal ? 0.2 : 0) + (s.wife ? 0.35 : 0) - (kn ? 0.25 : 0);
    if (Math.random() < obey) {
      s.task = act === "stay" ? { k: SK.SLEEP, t: 0, done: false, stay: true } : { k: act === "follow" ? SK.FOLLOW : SK.SLEEP, t: 0, done: false, ordered: true };
      if (act === "stay") s.hold = 300;
      s.th = act === "follow" ? "Иду." : act === "stay" ? "Хорошо, подожду здесь." : "Пойду отдохну.";
    } else s.th = kn ? pick(["Не после того, что ты сделал.", "Сам иди, куда хочешь."]) : r.r > 40 ? "Не указывай мне." : "Не сейчас.";
    world.sendMessage(`§e<${s.name}>§f ${s.th}`);
  } else if (act === "hug" || act === "kiss" || act === "love") {
    affection(p, s, act);
  } else if (act === "mind") soulMenu(p, s);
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
  if (e.id === "fl:pong") { pongAt = system.currentTick; M.flags.netSeen = true; return; }
  if (e.id !== "fl:say") return;
  const p = e.sourceEntity?.typeId === "minecraft:player" ? e.sourceEntity : world.getAllPlayers()[0];
  if (p) godSpeaks(p, e.message); // повторы отсекает сама godSpeaks
});

// --- игрок меняет блоки в мире душ ---
function inZone(l) { if (!Z.ready) return null; const g = toGrid(l); return inside(g.x, g.y, g.z) ? g : null; }
world.afterEvents.playerBreakBlock.subscribe((ev) => { const g = inZone(ev.block.location); if (g) set(g.x, g.y, g.z, T.AIR, true); });
world.afterEvents.playerPlaceBlock.subscribe((ev) => { const l = ev.block.location; if (Z.prot.size < 60000) Z.prot.add(`${l.x},${l.y},${l.z}`); const g = inZone(l); if (g) set(g.x, g.y, g.z, fromReal(ev.block.typeId), true); });
world.afterEvents.playerBreakBlock.subscribe((ev) => { const l = ev.block.location; Z.prot.delete(`${l.x},${l.y},${l.z}`); });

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
  if (isGod) bump(s, GOD_ID, { t: -12, r: 18, f: -4, l: -3 });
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
