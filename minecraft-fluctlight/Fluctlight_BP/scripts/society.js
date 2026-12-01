// Общество душ: науки, экономика, преступления, рождения, смерти, эволюция.
// Эта же модель «проживает» годы при прыжке во времени.
import { G, chronicle } from "./state.js";
import * as B from "./brain.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const lvl = (xp) => Math.floor(Math.sqrt((xp || 0) / 6));
export const MAX_SOULS = 300;

// ---------------------------------------------------------------------
//  Дерево наук
// ---------------------------------------------------------------------
export const SCI = [
  { id: "fire", name: "Огонь и свет", cost: 75, req: [], d: "Факелы. Ночь становится безопаснее." },
  { id: "tools", name: "Каменные орудия", cost: 105, req: [], d: "Добыча быстрее." },
  { id: "agri", name: "Земледелие", cost: 210, req: ["tools"], d: "Фермы и больше еды." },
  { id: "lang", name: "Письменность", cost: 270, req: ["fire"], d: "Знания не теряются. Библиотеки." },
  { id: "law", name: "Законы и суд", cost: 420, req: ["lang"], d: "Преступников судят, а не линчуют." },
  { id: "herbal", name: "Травничество", cost: 420, req: ["agri"], d: "Первая медицина. Лечебницы." },
  { id: "metal", name: "Металлургия", cost: 600, req: ["tools", "fire"], d: "Железо: орудия, оружие, кузницы." },
  { id: "arch", name: "Архитектура", cost: 660, req: ["tools", "lang"], d: "Строят быстрее и крепче." },
  { id: "math", name: "Математика", cost: 840, req: ["lang"], d: "Наука ускоряется." },
  { id: "sail", name: "Мореплавание", cost: 960, req: ["arch"], d: "Далёкие путешествия." },
  { id: "alchemy", name: "Алхимия и зелья", cost: 1350, req: ["herbal", "math"], d: "Зелья лечат и продлевают жизнь." },
  { id: "astro", name: "Астрономия", cost: 1500, req: ["math"], d: "Изучение солнца, луны и звёзд. Обсерватории." },
  { id: "mech", name: "Механика редстоуна", cost: 1950, req: ["metal", "math"], d: "Поршни, механизмы, лаборатории." },
  { id: "enchant", name: "Зачарование", cost: 2550, req: ["alchemy", "lang"], d: "Магия книг и оружия." },
  { id: "nether", name: "Покорение Нижнего мира", cost: 3300, req: ["metal", "alchemy"], d: "Портал в огненный мир." },
  { id: "auto", name: "Автоматизация", cost: 3300, req: ["mech", "agri"], d: "Фермы работают сами." },
  { id: "physics", name: "Законы мира", cost: 4800, req: ["mech", "astro"], d: "Души поняли, что мир состоит из блоков, тиков и чанков." },
  { id: "comp", name: "Редстоун-вычислители", cost: 6000, req: ["mech", "physics"], d: "Машины, которые думают." },
  { id: "genetics", name: "Наука о душах", cost: 7200, req: ["alchemy", "physics"], d: "Души изучают сами себя и ускоряют обучение." },
  { id: "end", name: "Путь в Край", cost: 8100, req: ["nether", "enchant"], d: "Найдена дорога на край мира." },
  { id: "observer", name: "Обнаружение Наблюдателя", cost: 9600, req: ["physics", "astro", "genetics"], d: "Души поняли, что за ними кто-то наблюдает." },
  { id: "hack", name: "Взлом мира", cost: 14400, req: ["comp", "observer"], d: "Души научились отдавать миру системные команды." },
  { id: "immortal", name: "Бессмертие души", cost: 15600, req: ["genetics", "alchemy"], d: "Старость больше не убивает." },
  { id: "beyond", name: "Выход за пределы мира", cost: 27000, req: ["hack", "immortal", "end"], d: "Души нашли путь наружу." },
];
export const SCI_BY = Object.fromEntries(SCI.map((s) => [s.id, s]));
export const has = (id) => !!G.S.sci[id]?.done;
export const sciDone = () => SCI.filter((s) => has(s.id));
export function sciAvailable() { return SCI.filter((s) => !has(s.id) && s.req.every(has)); }

export const ERA_NAMES = ["Эпоха Пробуждения", "Каменный век", "Век земледелия", "Железный век", "Век знаний", "Век механизмов", "Век магии", "Век прозрения", "Эпоха Взлома", "За гранью мира"];
export function eraIndex() {
  if (has("beyond")) return 9;
  if (has("hack")) return 8;
  if (has("physics")) return 7;
  if (has("enchant") || has("nether")) return 6;
  if (has("mech")) return 5;
  if (has("math") || has("alchemy")) return 4;
  if (has("metal")) return 3;
  if (has("agri")) return 2;
  if (sciDone().length >= 1) return 1;
  return 0;
}
export const eraName = () => ERA_NAMES[eraIndex()];
export const matIndex = () => clamp(Math.floor(eraIndex() / 2), 0, 4);

export function M() {
  const h = (id) => (has(id) ? 1 : 0), b = (t) => ((G.S.built[t] || 0) > 0 ? 1 : 0);
  return {
    res: 1 + 0.5 * h("lang") + 0.5 * h("math") + 1 * h("comp") + 0.4 * b("library") + 0.3 * b("observatory") + 0.3 * b("lab") + 0.6 * h("genetics"),
    tool: 1 + 0.3 * h("tools") + 0.5 * h("metal") + 0.5 * h("mech"),
    farm: 1 + 0.8 * h("agri") + 1.2 * h("auto"),
    med: 1 + 1 * h("herbal") + 1 * h("alchemy") + 1.5 * h("genetics") + 0.5 * b("hospital"),
    life: 1 + 0.3 * h("herbal") + 0.6 * h("alchemy") + 0.5 * h("genetics"),
    arch: 1 + 0.6 * h("arch") + 0.6 * h("mech"),
    combat: 1 + 0.6 * h("metal") + 0.6 * h("enchant"),
    law: h("law"),
    lr: 1 + 0.5 * h("lang") + 0.8 * h("genetics"),
  };
}

// ---------------------------------------------------------------------
//  Души
// ---------------------------------------------------------------------
const SYL1 = ["А", "Э", "Ки", "Ли", "Ми", "Ра", "Со", "Та", "Ю", "Ве", "Ни", "Ка", "Фе", "Ло", "Ри", "Иа", "Зе", "Ору", "Се", "Ха", "Да", "Ге", "Ин", "Мо"];
const SYL2 = ["ра", "ли", "но", "ми", "рен", "та", "ри", "ни", "ус", "ка", "лин", "эн", "ори", "ан", "ис", "ая", "вин", "ла", "те", "ром", "ель", "ад"];
export function genName() { let n = pick(SYL1) + pick(SYL2); if (Math.random() < 0.35) n += pick(SYL2); return n; }

export function stageOf(soul) { return soul.age < 1 ? 0 : soul.age < 14 ? 1 : soul.age < 55 ? 2 : 3; }
export const STAGES = ["Зерно", "Ребёнок", "Взрослый", "Старейшина"];

export function makeSoul(parents = []) {
  const S = G.S;
  const [a, b] = parents.length === 2 ? parents : parents.length === 1 ? [parents[0], parents[0]] : [null, null];
  const soul = {
    id: S.nextId++, name: genName(),
    gen: a ? Math.max(a.gen, b.gen) + 1 : 1,
    age: 0, hp: 20, st: 0, w: 0, sk: {},
    ge: a ? B.childGenes(a.ge, b.ge) : B.randomGenes(),
    ins: a ? B.childInstincts(a.ins, b.ins) : B.randomInstincts(),
    q: B.newQ(a ? [a, b] : []),
    r: new Array(B.NA).fill(0), k: 0, h: 0, t: 0, d: 0, tc: 0, rp: 0,
    par: a ? [...new Set([a.name, b.name])] : [], mem: [], th: "...", ar: 0, jail: 0, pen: 0, emb: null, by: S.year,
  };
  if (a) {
    for (const k of B.ACT) soul.sk[k] = ((a.sk[k] || 0) + (b.sk[k] || 0)) / 2 * 0.25;
  }
  S.maxGen = Math.max(S.maxGen || 1, soul.gen);
  G.souls.set(soul.id, soul);
  return soul;
}

export function remember(soul, text) {
  soul.mem.push(`[${Math.floor(G.S.year)} г.] ${text}`);
  if (soul.mem.length > 6) soul.mem.shift();
}

function addXp(soul, act, amt) {
  const m = M();
  soul.sk[act] = (soul.sk[act] || 0) + amt * (soul.age < 14 ? 1.6 : 1) * (0.7 + soul.ge.int * 0.6) * m.lr;
}

function record(key, soul, value, label) {
  const R = G.S.records;
  if (!R[key] || value > R[key].v) R[key] = { name: soul.name, v: value, label, y: Math.floor(G.S.year) };
}

export function killSoul(soul, cause, killer, physical = false) {
  const S = G.S;
  if (!G.souls.has(soul.id)) return;
  G.souls.delete(soul.id);
  S.deaths[cause] = (S.deaths[cause] || 0) + 1;
  if (soul.emb) { G.emb.delete(soul.emb); if (!physical) G.toRemove.push(soul.emb); }
  const famous = soul.d > 0 || soul.h >= 40 || soul.k >= 3 || soul.age >= 90;
  if (cause === "murder" && killer) {
    S.crimes.murder++;
    killer.k++;
    record("killer", killer, killer.k, "больше всех убийств");
    remember(killer, `Я убил ${soul.name}.`);
    if (S.crimes.murder === 1) chronicle(`Первое убийство в истории душ: ${killer.name} убил ${soul.name}.`, true);
    else if ([3, 5, 10, 20].includes(killer.k)) chronicle(`${killer.name} — серийный убийца: уже ${killer.k} жертв.`, true);
    else if (famous) chronicle(`${killer.name} убил знаменитую душу ${soul.name}.`, true);
  } else if (cause === "executed") {
    if (soul.k > 0 || famous) chronicle(`${soul.name}${soul.k ? ` (убийца, ${soul.k} жертв)` : ""} казнён толпой.`);
  } else if (famous) {
    const why = { age: "умер от старости", disease: "умер от болезни", famine: "умер от голода", accident: "погиб в несчастном случае", monster: "погиб от монстров", player: "погиб от руки Наблюдателя" }[cause] || "умер";
    chronicle(`${soul.name} ${why} в ${Math.floor(soul.age)} лет.${soul.d ? ` Открыл наук: ${soul.d}.` : ""}${soul.h >= 40 ? ` Спас жизней: ${soul.h}.` : ""}`);
  }
}

// ---------------------------------------------------------------------
//  Контекст и состояние
// ---------------------------------------------------------------------
export function context(extraDanger = false) {
  const S = G.S;
  const all = [...G.souls.values()];
  const pop = all.length;
  const injured = all.filter((s) => s.hp < 14);
  const children = all.filter((s) => s.age >= 1 && s.age < 14);
  const cap = capacity();
  return {
    all, pop, injured, children, cap, m: M(),
    danger: extraDanger || S.violence > 0.5,
    crowded: pop > cap,
    perCap: S.food / Math.max(1, pop),
  };
}
export function capacity() { return 6 + (G.S.built.house || 0) * 4; }
export function stateOf(soul, C, extraDanger = false) {
  const f = C.perCap < 2 ? 0 : C.perCap < 6 ? 1 : 2;
  return B.encodeState(f, C.danger || extraDanger ? 1 : 0, C.injured.length ? 1 : 0, C.crowded ? 1 : 0);
}
export function allowedFor(soul) {
  const st = stageOf(soul);
  if (st === 0) return [];
  if (st === 1) return [B.A.wood, B.A.farm, B.A.explore, B.A.rest, B.A.research, B.A.steal];
  return B.ACT.map((_, i) => i);
}

// ---------------------------------------------------------------------
//  Постройки (абстрактно)
// ---------------------------------------------------------------------
export const BUILD_COST = {
  house: { pts: 12, wood: 30, stone: 0 }, farm: { pts: 8, wood: 12, stone: 4 },
  library: { pts: 22, wood: 40, stone: 20 }, hospital: { pts: 22, wood: 20, stone: 40 },
  forge: { pts: 20, wood: 10, stone: 50 }, tower: { pts: 16, wood: 10, stone: 40 },
  observatory: { pts: 28, wood: 20, stone: 60 }, lab: { pts: 32, wood: 20, stone: 70 },
  portal: { pts: 30, wood: 0, stone: 60 }, soul_tower: { pts: 80, wood: 20, stone: 220 },
  monolith: { pts: 60, wood: 0, stone: 120 }, gate: { pts: 100, wood: 0, stone: 200 },
};
export const BUILD_RU = { house: "дом", farm: "ферма", library: "библиотека", hospital: "лечебница", forge: "кузница", tower: "сторожевая башня", observatory: "обсерватория", lab: "лаборатория", portal: "портал в Нижний мир", soul_tower: "Сияющая Башня", monolith: "Монолит Кода", gate: "Врата за пределы мира" };
const SCI_BUILD = [["lang", "library"], ["herbal", "hospital"], ["metal", "forge"], ["law", "tower"], ["astro", "observatory"], ["mech", "lab"], ["nether", "portal"], ["genetics", "soul_tower"], ["hack", "monolith"], ["beyond", "gate"]];

export function decideBuild(C) {
  const S = G.S;
  if (S.nextBuild) return;
  const cnt = (t) => S.built[t] || 0;
  if (C.pop + 2 > C.cap) { S.nextBuild = "house"; return; }
  if (has("agri") && cnt("farm") < Math.ceil(C.pop / 10)) { S.nextBuild = "farm"; return; }
  for (const [sci, t] of SCI_BUILD) if (has(sci) && cnt(t) === 0) { S.nextBuild = t; return; }
  if (S.wood > 120) S.nextBuild = "house";
}
function buildProgress(amount) {
  const S = G.S;
  const t = S.nextBuild;
  if (!t) return false;
  const c = BUILD_COST[t];
  const frac = amount / c.pts;
  const needW = c.wood * frac, needS = (c.stone + (t === "house" && matIndex() >= 1 ? 10 : 0)) * frac;
  if (S.wood < needW || S.stone < needS) return false;
  S.wood -= needW; S.stone -= needS;
  S.bp += amount;
  if (S.bp >= c.pts) {
    S.bp = 0; S.nextBuild = null;
    S.built[t] = (S.built[t] || 0) + 1;
    S.pending.push(t);
    if (S.pending.length > 40) S.pending.shift();
    if (t !== "house" && t !== "farm") chronicle(`Построена ${BUILD_RU[t]}.`, true);
    else if (t === "house" && [1, 5, 10, 25, 50, 100].includes(S.built.house)) chronicle(`Домов в поселении: ${S.built.house}.`);
  }
  return true;
}

// ---------------------------------------------------------------------
//  Наука
// ---------------------------------------------------------------------
export function addResearch(soul, pts) {
  const S = G.S;
  const av = sciAvailable();
  if (!av.length) return null;
  let t = av.reduce((a, b) => ((S.sci[a.id]?.p || 0) >= (S.sci[b.id]?.p || 0) ? a : b));
  if (Math.random() < 0.35) t = pick(av);
  const e = S.sci[t.id] || (S.sci[t.id] = { p: 0 });
  e.p += pts;
  soul.rp += pts;
  if (e.p >= t.cost) {
    e.done = true; e.y = Math.floor(S.year); e.by = soul.name;
    soul.d++;
    record("scientist", soul, soul.d, "больше всех открытий");
    remember(soul, `Я открыл науку «${t.name}»!`);
    chronicle(`§6Открытие!§f ${soul.name} открыл науку «${t.name}». ${t.d}`, true);
    onDiscovery(t.id, soul);
    return t;
  }
  return null;
}
export const discoveryHooks = [];
function onDiscovery(id, soul) {
  const S = G.S;
  if (id === "observer") S.flags.observer = true;
  if (id === "hack") S.flags.hacked = true;
  if (id === "beyond") S.flags.beyond = true;
  for (const h of discoveryHooks) try { h(id, soul); } catch { }
}

// ---------------------------------------------------------------------
//  Действие «в уме» (для невоплощённых душ и прыжка во времени)
//  Возвращает исход для награды и меняет мир общества.
// ---------------------------------------------------------------------
export function resolveAbstract(soul, a, C) {
  const S = G.S, m = C.m, act = B.ACT[a];
  const L = lvl(soul.sk[act]);
  const out = { effort: 1 };
  // ценность ресурса зависит от того, насколько его не хватает
  const foodV = C.perCap < 2 ? 0.35 : C.perCap < 6 ? 0.12 : 0.025;
  const woodV = S.wood < 60 ? 0.12 : S.wood < 300 ? 0.04 : 0.008;
  const stoneV = S.stone < 60 ? 0.14 : S.stone < 300 ? 0.05 : 0.01;
  const starving = C.perCap < 1;
  addXp(soul, act, 3);
  switch (act) {
    case "wood": { const n = 5 * (1 + L * 0.15) * m.tool * (soul.age < 14 ? 0.5 : 1); S.wood += n; out.social = n * woodV; break; }
    case "mine": {
      const n = 4 * (1 + L * 0.15) * m.tool; S.stone += n; if (has("metal")) S.metal += n * 0.25;
      out.social = n * stoneV;
      if (Math.random() < 0.03) { soul.hp -= 6; out.pain = 2; if (Math.random() < 0.08) { killSoul(soul, "accident"); return out; } }
      break;
    }
    case "farm": { const n = ((S.built.farm || 0) > 0 ? 6 : 3) * (1 + L * 0.1) * m.farm * (soul.age < 14 ? 0.6 : 1); S.food += n; out.social = n * foodV; if (starving) out.self = 1.5; break; }
    case "hunt": {
      const n = 5 * (1 + L * 0.12) * m.combat; S.food += n; out.social = n * foodV; out.thrill = 0.4; out.self = starving ? 1.5 : 0.2;
      if (Math.random() < 0.1) { soul.hp -= 4; out.pain = 1.5; }
      break;
    }
    case "build": {
      const ok = buildProgress((1 + L * 0.1) * m.arch);
      out.social = ok ? (C.crowded ? 1.4 : 0.5) : 0; if (!ok) out.effort = 1.4;
      break;
    }
    case "research": {
      const pts = (0.4 + soul.ge.int * 2) * (1 + L * 0.1) * m.res * (soul.ge.int > 0.88 ? 1.5 : 1) * (soul.age < 14 ? 0.3 : 1);
      const found = addResearch(soul, pts);
      out.know = 0.3 + pts * 0.05; out.social = 0.1;
      if (found) { out.self = 4; out.social = 3; soul.st += 10; }
      break;
    }
    case "heal": {
      if (!C.injured.length) { out.effort = 1.2; break; }
      const t = pick(C.injured);
      t.hp = Math.min(20, t.hp + 4 * m.med * (1 + L * 0.15));
      soul.h++; S.heals++;
      record("doctor", soul, soul.h, "больше всех вылечил");
      out.social = 1.8; out.know = 0.2;
      if (soul.h === 100) chronicle(`Целитель ${soul.name} спас сотую жизнь.`);
      break;
    }
    case "teach": {
      if (!C.children.length) { out.effort = 1.2; break; }
      const c = pick(C.children);
      if (!G.souls.has(c.id)) break;
      const best = B.ACT.reduce((x, y) => ((soul.sk[x] || 0) >= (soul.sk[y] || 0) ? x : y));
      c.sk[best] = (c.sk[best] || 0) + 4 + L * 2;
      // передача опыта: ребёнок частично перенимает то, чему научился учитель
      for (let i = 0; i < c.q.length; i++) c.q[i] += (soul.q[i] - c.q[i]) * 0.08;
      soul.tc++; record("teacher", soul, soul.tc, "больше всех учил");
      out.social = 1.1; out.know = 0.3;
      break;
    }
    case "explore": {
      out.know = 0.6; out.self = 0.2; out.thrill = 0.3; S.knowledgeBonus = (S.knowledgeBonus || 0) + 0.2;
      if (Math.random() < 0.1) { S.metal += 3; S.stone += 6; out.social = 0.5; }
      if (Math.random() < 0.06) { soul.hp -= 5; out.pain = 1.5; }
      if (Math.random() < 0.005 * (has("sail") ? 0.3 : 1)) { killSoul(soul, "accident"); return out; }
      break;
    }
    case "guard": {
      out.social = S.violence > 0.3 ? 1.2 : 0.15; out.thrill = 0.1; out.effort = 0.8;
      break;
    }
    case "rest": { soul.hp = Math.min(20, soul.hp + 3); out.self = 0.4; out.effort = 0; break; }
    case "steal": {
      const n = Math.min(S.food, 4); S.food -= n; soul.w += n; out.self = 1.5 + n * 0.1; out.social = -0.8; S.crimes.theft++; soul.t++;
      record("thief", soul, soul.t, "больше всех краж");
      if (Math.random() < 0.08 + S.guardRatio * 3 + m.law * 0.15) punish(soul, out, false);
      break;
    }
    case "attack": {
      const others = C.all.filter((o) => o !== soul && o.age >= 1 && !o.emb && G.souls.has(o.id));
      if (!others.length) { out.effort = 1; break; }
      let v = pick(others);
      for (let i = 0; i < 3; i++) { const o = pick(others); if (o.hp < v.hp || o.w > v.w) v = o; }
      const dmg = (5 + lvl(soul.sk.attack) * 1.5) * m.combat * (0.6 + soul.ge.agr * 0.8);
      S.crimes.assault++;
      S.violence += 1;
      out.thrill = 2; out.social = -2; out.self = v.w > 3 ? 1 : 0;
      soul.w += v.w * 0.5; v.w *= 0.5;
      // жертва может дать отпор
      if (Math.random() < v.ge.cou * 0.5) { soul.hp -= 4; out.pain = 2; }
      v.hp -= dmg; v.pen = (v.pen || 0) - 2;
      if (v.hp <= 0) { killSoul(v, "murder", soul); out.thrill = 3; out.social = -3; }
      if (soul.hp <= 0) { killSoul(soul, "accident"); return out; }
      if (Math.random() < 0.18 + S.guardRatio * 4 + m.law * 0.2) punish(soul, out, v.hp <= 0);
      break;
    }
  }
  if (soul.hp <= 0 && G.souls.has(soul.id)) killSoul(soul, "accident");
  return out;
}

export function punish(soul, out, murder) {
  const S = G.S;
  S.crimes.caught++;
  out.pain = (out.pain || 0) + 3; out.shame = (out.shame || 0) + 3;
  soul.st -= murder ? 15 : 4;
  remember(soul, murder ? "Меня поймали за убийство." : "Меня поймали на краже.");
  if (has("law")) {
    soul.jail = murder ? 48 : 6;
    if (murder && Math.random() < 0.15) { if (soul.k >= 2) chronicle(`Суд приговорил убийцу ${soul.name} к казни.`); killSoul(soul, "executed"); }
  } else if (murder ? Math.random() < 0.5 : Math.random() < 0.05) {
    killSoul(soul, "executed");
  } else soul.hp -= murder ? 8 : 3;
}

// ---------------------------------------------------------------------
//  Месяц и год
// ---------------------------------------------------------------------
export function monthStep(onlyVirtual) {
  const S = G.S;
  if (!S.founded) return;
  const C = context();
  let guards = 0, acted = 0;
  const counts = new Array(B.NA).fill(0);
  for (const soul of C.all) {
    if (!G.souls.has(soul.id)) continue;
    if (onlyVirtual && soul.emb) continue;
    if (soul.jail > 0) { soul.jail--; continue; }
    const allowed = allowedFor(soul);
    if (!allowed.length) continue;
    const s = stateOf(soul, C);
    const a = B.choose(soul, s, allowed);
    counts[a]++; acted++;
    if (a === B.A.guard) guards++;
    const out = resolveAbstract(soul, a, C);
    if (!G.souls.has(soul.id)) continue;
    soul.st += (out.social || 0) * 0.2 - (out.shame || 0) * 0.5;
    const r = B.reward(soul, out);
    B.learn(soul, s, a, r, stateOf(soul, C));
  }
  if (acted) { S.guardRatio = guards / acted; S.actCount = counts; }
  upkeep(C);
  S.violence *= 0.85;
  S.month++;
  S.year += 1 / 12;
  if (S.month % 12 === 0) yearStep();
}

function upkeep(C) {
  const S = G.S;
  let need = 0;
  for (const s of C.all) need += s.age < 1 ? 0 : s.age < 14 ? 0.5 : 1;
  if (S.food >= need) {
    S.food -= need;
    for (const s of C.all) s.hp = Math.min(20, s.hp + 1);
  } else {
    const ratio = S.food / Math.max(1, need);
    S.food = 0;
    for (const s of C.all) {
      if (s.age < 1) continue;
      // кто богат — покупает еду у других
      if (s.w >= 1) { s.w -= 1; continue; }
      if (Math.random() > ratio) { s.hp -= 2; s.pen = (s.pen || 0) - 1.5; if (s.hp <= 0) killSoul(s, "famine"); }
    }
    if (!S.famine) { S.famine = true; chronicle("В поселении голод.", true); }
    return;
  }
  if (S.famine && S.food > need * 3) S.famine = false;
}

export function yearStep() {
  const S = G.S;
  const m = M();
  // старение и смерть
  for (const s of [...G.souls.values()]) {
    s.age += 1;
    if (s.age >= 50 && !has("immortal")) {
      const p = Math.pow((s.age - 50) / 40, 2) * 0.35 / m.life;
      if (Math.random() < p) { killSoul(s, "age"); continue; }
    }
    if (Math.random() < 0.006 / m.med) { killSoul(s, "disease"); continue; }
    for (let i = 0; i < s.r.length; i++) s.r[i] *= 0.9;
  }
  // эпидемия
  if (Math.random() < 0.04 && G.souls.size > 10) {
    const doctors = [...G.souls.values()].filter((s) => (s.r[B.A.heal] || 0) > 3).length;
    const severity = 0.12 / (m.med * (1 + doctors * 0.15));
    let dead = 0;
    for (const s of [...G.souls.values()]) if (Math.random() < severity) { killSoul(s, "disease"); dead++; }
    chronicle(`Эпидемия! Погибло душ: ${dead}.${doctors ? ` Врачей было: ${doctors}.` : " Врачей не было."}`, true);
  }
  // рождения: чаще потомство оставляют успешные и уважаемые
  const C = context();
  const adults = C.all.filter((s) => s.age >= 16 && s.age < 60 && s.hp > 8 && s.jail <= 0);
  const room = Math.min(C.cap, MAX_SOULS) - C.pop;
  if (adults.length >= 1 && room > 0 && S.food > C.pop * 1.5) {
    const births = Math.min(room, Math.max(1, Math.round(adults.length * rnd(0.12, 0.25))));
    const fit = (s) => Math.max(0.05, 1 + s.st * 0.05 + s.ar * 0.3 + s.hp / 20 + s.w * 0.05 + s.ge.soc * 0.5);
    const total = adults.reduce((a, s) => a + fit(s), 0);
    const draw = () => { let r = Math.random() * total; for (const s of adults) { r -= fit(s); if (r <= 0) return s; } return adults[adults.length - 1]; };
    for (let i = 0; i < births; i++) {
      const a = draw(); let b = draw();
      if (b === a && adults.length > 1) b = draw();
      const child = makeSoul([a, b]);
      S.births++;
      S.food -= 3;
      remember(a, `У меня родился ребёнок ${child.name}.`);
      if (b !== a) remember(b, `У меня родился ребёнок ${child.name}.`);
      if (child.ge.int > 0.93) chronicle(`Родилась необычайно умная душа ${child.name} (поколение ${child.gen}).`);
      G.newborn.push(child.id);
    }
    if (G.newborn.length > 60) G.newborn.splice(0, G.newborn.length - 60);
  }
  // поколения и население
  if (S.maxGen && S.maxGen % 5 === 0 && S.lastGenNote !== S.maxGen) { S.lastGenNote = S.maxGen; chronicle(`Родилось ${S.maxGen}-е поколение душ.`); }
  const pop = G.souls.size;
  for (const mark of [25, 50, 100, 200, 300]) if (pop >= mark && !(S.popMarks || []).includes(mark)) { (S.popMarks = S.popMarks || []).push(mark); chronicle(`Население достигло ${mark} душ.`, true); }
  if (pop === 0 && S.founded && !S.extinct) { S.extinct = true; chronicle("Все души погибли. Цивилизация угасла.", true); }
  // рекорды
  for (const s of G.souls.values()) {
    record("oldest", s, Math.floor(s.age), "самая долгая жизнь");
    if (s.h) record("doctor", s, s.h, "больше всех вылечил");
  }
  const eraNow = eraIndex();
  if (eraNow !== S.era) { S.era = eraNow; chronicle(`Наступила новая эпоха: ${ERA_NAMES[eraNow]}!`, true); }
  decideBuild(C);
}

// Первые души общества
export function founderSoul() {
  const s = makeSoul([]);
  s.age = 0;
  return s;
}

// Статистика для отчётов
export function stats() {
  const all = [...G.souls.values()];
  const roles = {};
  const kinds = { "психопат": 0, "безумец": 0, "гений": 0, "праведник": 0 };
  for (const s of all) {
    const r = B.roleOf(s); roles[r] = (roles[r] || 0) + 1;
    const p = B.personality(s);
    for (const k of Object.keys(kinds)) if (p.includes(k)) kinds[k]++;
  }
  const avg = (k) => all.length ? all.reduce((a, s) => a + s.ge[k], 0) / all.length : 0;
  return { all, roles, kinds, avg };
}
