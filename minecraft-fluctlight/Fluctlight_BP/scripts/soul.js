// =====================================================================
//  Душа: тело, чувства, влечения, действия, рождение и смерть.
//  Душа не знает, что она душа. Для неё это просто жизнь.
// =====================================================================
import * as NN from "./nn.js";
import { randomGenome, childGenome, express, genomeFromTraits } from "./genome.js";
import { rel as relOf, bump, decay as relDecay, witnessAffair } from "./relations.js";
import { isProt, protKey } from "./grid.js";
import { socialLine } from "./social.js";
import { YEAR, Z, T, TN, W, D, get, set, solid, lit, sheltered, solidFor, isNight, I, inside, standable, surfaceY, exposed, nearType, KINDS, CMD_DEFS, NSYM, creatureMove, XYZ } from "./grid.js";

// Общее состояние мира душ (сохраняется)
export const M = {
  souls: new Map(), nextId: 1, year: 0, births: 0, maxGen: 1,
  deaths: {}, chronicle: [], firsts: {}, cmds: [], syl: [], lang: [], flags: {}, events: [],
  people: {},   // архив всех людей, когда-либо живших (для родословной)
  hist: [],     // летопись в числах: по годам
  trade: {},    // что люди отдают чужим и что получают взамен
};
export const hooks = { onSocial: null, onCommand: null, onChronicle: null, onUtter: null, onHitGod: null, onHeirBorn: null, onWarn: null, onBastardBorn: null };

// глагол после имени женщины — в женском роде («Гезн провела ночь», а не «провёл»)
const FEM = { "нашёл": "нашла", "пришёл": "пришла", "прочёл": "прочла", "ушёл": "ушла", "произнёс": "произнесла", "принёс": "принесла" };
function femVerb(v) {
  if (FEM[v]) return FEM[v];
  if (/лся$/.test(v)) return v.replace(/лся$/, "лась");
  if (/ёл$/.test(v)) return v.replace(/ёл$/, "ела");
  if (/л$/.test(v)) return v + "а";
  return v;
}
export function genderize(text) {
  for (const s of M.souls.values()) {
    if (s.sex() !== 1 || !text.includes(s.name + " ")) continue;
    text = text.replace(new RegExp(`(${s.name} (?:впервые |случайно |сама |сам )?)([а-яё]+)`, "g"), (m, pre, v) => pre.replace("сам ", "сама ") + femVerb(v));
  }
  return text;
}
export function chronicle(text, loud = false) {
  text = genderize(text);
  M.chronicle.push({ y: Math.floor(M.year), t: text });
  if (M.chronicle.length > 150) M.chronicle.splice(0, M.chronicle.length - 150);
  if (hooks.onChronicle) hooks.onChronicle(text, loud);
}
export function first(key, text) {
  if (M.firsts[key]) return false;
  M.firsts[key] = { y: Math.floor(M.year), t: text };
  chronicle("§6Впервые:§f " + text, true);
  return true;
}

// Врождённые умения. Что и когда делать, решает мозг.
export const ACT = ["искать еду", "есть", "охотиться", "рубить дерево", "добывать камень", "мастерить", "строить дом", "спать", "драться", "бежать", "идти за Вождём", "быть с семьёй", "возделывать поле", "ставить свет", "исследовать"];
export const SK = { FORAGE: 0, EAT: 1, HUNT: 2, CHOP: 3, MINE: 4, CRAFT: 5, BUILD: 6, SLEEP: 7, FIGHT: 8, FLEE: 9, FOLLOW: 10, SOCIAL: 11, FARM: 12, LIGHT: 13, EXPLORE: 14 };
// индексы действий
const A_FWD = 0, A_LEFT = 1, A_RIGHT = 2, A_BACK = 3, A_BREAK = 4, A_PLACE = 5, A_USE = 6, A_EAT = 7, A_HIT = 8, A_GIVE = 9, A_CRAFT = 10, A_SEL = 11, A_REST = 12, A_MATE = 13, A_WRITE = 14;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // С, В, Ю, З

export const ITEM_RU = {
  berries: "ягоды", apple: "яблоко", meat: "сырое мясо", cooked_meat: "жареное мясо", wheat: "пшеница", bread: "хлеб", elixir: "эликсир",
  seeds: "семена", sapling: "саженец", wood: "бревно", planks: "доски", sticks: "палки", stone: "камень", dirt: "земля", sand: "песок",
  coal: "уголь", iron_ore: "железная руда", iron: "железо", hide: "шкура", torch: "факел", stone_tool: "каменная кирка",
  wooden_sword: "деревянный меч", stone_sword: "каменный меч", iron_sword: "железный меч", leather_armor: "кожаная броня", iron_armor: "железная броня",
  furnace: "печь", glass: "стекло", door: "дверь", bed: "лежанка", book: "чистая книга", written_book: "исписанная книга",
};
export const ITEMS = Object.keys(ITEM_RU);
// питательность: готовое мясо и хлеб сытнее ягод и яблок, сырое зерно почти не кормит
const FOOD = { cooked_meat: 0.55, bread: 0.45, meat: 0.3, apple: 0.2, berries: 0.18, wheat: 0.06, elixir: 0.1 };
// голод: 1 реальная минута при x1 = 120 шагов. Взрослый полностью сыт -> 0.6 за ~9 мин, до смерти от голода ~15 мин;
// ребёнок голодает быстрее (~12 мин), беременная - на четверть быстрее
const HUNGER_ADULT = 1 / 1800, HUNGER_CHILD = 1 / 1500, HUNGER_BABY = 0.0008;
const WARN_EVERY = 360; // шагов (3 реальные минуты) между жалобами Вождю
const PLACE = { dirt: T.GROUND, planks: T.PLANKS, stone: T.COBBLE, wood: T.LOG, sand: T.SAND, torch: T.TORCH, furnace: T.FURNACE, glass: T.GLASS, door: T.DOOR, bed: T.BED };
const WEAPON = { iron_sword: 5, stone_sword: 3, wooden_sword: 2, stone_tool: 1.5 };
// Тайные рецепты мира (души их не знают — только пробуют). fire — нужен огонь рядом, furnace — печь рядом.
const RECIPES = [
  { id: "planks", in: { wood: 1 }, out: { planks: 4 } },
  { id: "sticks", in: { planks: 2 }, out: { sticks: 4 } },
  { id: "torch", in: { sticks: 1, coal: 1 }, out: { torch: 4 } },
  { id: "stone_tool", in: { sticks: 2, stone: 3 }, out: { stone_tool: 1 } },
  { id: "wooden_sword", in: { sticks: 1, planks: 2 }, out: { wooden_sword: 1 } },
  { id: "stone_sword", in: { sticks: 1, stone: 2 }, out: { stone_sword: 1 } },
  { id: "furnace", in: { stone: 8 }, out: { furnace: 1 } },
  { id: "iron", in: { iron_ore: 1, coal: 1 }, out: { iron: 1 }, furnace: true },
  { id: "glass", in: { sand: 1, coal: 1 }, out: { glass: 1 }, furnace: true },
  { id: "iron_sword", in: { sticks: 1, iron: 2 }, out: { iron_sword: 1 } },
  { id: "iron_armor", in: { iron: 5 }, out: { iron_armor: 1 } },
  { id: "leather_armor", in: { hide: 4 }, out: { leather_armor: 1 } },
  { id: "door", in: { planks: 6 }, out: { door: 2 } },
  { id: "bed", in: { planks: 3, hide: 3 }, out: { bed: 1 } },
  { id: "book", in: { hide: 1, planks: 1 }, out: { book: 1 } },
  { id: "bread", in: { wheat: 3 }, out: { bread: 1 } },
  { id: "cooked_meat", in: { meat: 1, coal: 1 }, out: { cooked_meat: 1 }, fireFree: "coal" },
  { id: "elixir", in: { berries: 3, wheat: 1 }, out: { elixir: 1 }, fire: true },
];
const RECIPE_RU = { planks: "доски из брёвен", sticks: "палки", torch: "факелы", stone_tool: "каменную кирку", wooden_sword: "деревянный меч", stone_sword: "каменный меч", furnace: "печь", iron: "выплавку железа", glass: "стекло", iron_sword: "железный меч", iron_armor: "железную броню", leather_armor: "кожаную броню", door: "двери", bed: "лежанку", book: "книгу", bread: "хлеб", cooked_meat: "жарку мяса", elixir: "эликсир (восстанавливает ману)" };

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

const SYL1 = ["А", "Э", "Ки", "Ли", "Ми", "Ра", "Со", "Та", "Ю", "Ве", "Ни", "Ка", "Фе", "Ло", "Ри", "Иа", "Зе", "Ору", "Се", "Ха", "Да", "Ге", "Ин", "Мо"];
const SYL2 = ["ра", "ли", "но", "ми", "рен", "та", "ри", "ни", "ус", "ка", "лин", "эн", "ори", "ан", "ис", "ая", "вин", "ла", "те", "ром", "ель", "ад"];
export const genName = () => {
  for (let t = 0; t < 30; t++) {
    const n = pick(SYL1) + pick(SYL2) + (Math.random() < 0.35 || t > 10 ? pick(SYL2) : "");
    if (![...M.souls.values()].some((s) => s.name === n)) return n;
  }
  return pick(SYL1) + pick(SYL2) + pick(SYL2) + pick(SYL2);
};

// ---------------------------------------------------------------------
//  Гены — всё случайно, без «баланса»
// ---------------------------------------------------------------------
const DRIVES = ["food", "pain", "fear", "cur", "soc", "emp", "agr", "att", "lib"];
export const DRIVE_RU = { food: "голод", pain: "боль", fear: "страх темноты", cur: "любопытство", soc: "тяга к людям", emp: "сочувствие", agr: "агрессия", att: "привязанность к семье", lib: "тяга к близости", mag: "дар маны", dil: "трудолюбие" };
export const GOD_ID = -1;
export const look = (g) => (g.sex || 0) * 24 + (g.skin || 0) * 6 + (g.hair || 0);
// Текстуры: 0..6 — основатели, 7 — облик Вождя, 8..55 — сгенерированные внешности
export const N_FOUNDERS = 7, GOD_LOOK = 7, GEN_LOOK0 = 8;
// только 8 слотов: 0–1 мужчины, 2–6 женщины, 7 — Вождь. Старые внешности переносятся в слоты по полу.
const slot = (v, g) => (v != null && v >= 0 && v < 8 ? v : (g.sex ?? 0) === 0 ? 0 : 2);
export const headOf = (g) => slot(g.head, g);
export const bodyOf = (g) => slot(g.body, g);
// Гены → признаки. Подробности наследования — в genome.js
function fromGenome(gn, extra) {
  const p = express(gn);
  return {
    food: p.food, pain: p.pain, fear: p.fear, cur: p.cur, soc: p.soc, emp: p.emp, agr: p.agr, att: p.att, lib: p.lib, dil: p.dil, mag: p.mag,
    sex: p.sex, life: p.life, height: p.height, fert: p.fert, sick: p.sick, carrier: p.carrier, blood: p.blood, eye: p.eye, twins: p.twins,
    gn, ...extra,
  };
}
export function randomGenes(sex = null) {
  return fromGenome(randomGenome(sex), {
    temp: rnd(0.4, 1.6),       // насколько непредсказуемы поступки
    lr: rnd(0.002, 0.03),      // как быстро учится
    rx: { eat: rnd(0, 3), use: rnd(0, 3), flee: rnd(0, 2), rest: rnd(0, 2), mate: rnd(0, 3) }, // врождённые рефлексы
    skin: Math.floor(Math.random() * 4), hair: Math.floor(Math.random() * 6),
    iw: NN.randomWeights(),    // врождённое устройство мозга
  });
}
export const genomeOf = (g) => g.gn || (g.gn = genomeFromTraits(g));
// Внешность: голова и тело — из пула слотов своего пола; чем чаще слот у родителей, тем он вероятнее.
// Слот 7 (облик Вождя) сыновьям достаётся редко, слот 3 (облик жены) — дочерям иногда; чужим они не достаются вовсе.
export const LOOK_POOL = { 0: [0, 1, 7], 1: [2, 3, 4, 5, 6] };
export function rollSlot(sex, kin = [], not = -1) {
  const pool = LOOK_POOL[sex === 0 ? 0 : 1], rare = sex === 0 ? 7 : 3;
  const ws = pool.map((k) => (k === not ? 0 : k === rare ? (kin.includes(k) ? (sex === 0 ? 0.15 : 0.5) : 0) : 1 + 1.5 * kin.filter((x) => x === k).length));
  let r = Math.random() * ws.reduce((x, y) => x + y, 0);
  for (let i = 0; i < pool.length; i++) { r -= ws[i]; if (r < 0) return pool[i]; }
  return pool[0];
}
export function rollLook(sex, kin = []) {
  const head = rollSlot(sex, kin);
  let body = rollSlot(sex, kin);
  if (head === body && (head === 3 || head === 7)) body = rollSlot(sex, kin, head); // точная копия жены/Вождя — нет
  return { head, body };
}
// Однократно: у старых душ (кроме жены), что точь-в-точь копии слота 3 или 7, внешность перебрасывается
export function fixLooks() {
  if (M.flags.looksFixed) return 0;
  M.flags.looksFixed = true;
  let n = 0;
  for (const s of M.souls.values()) {
    if (s.wife) continue;
    const h = headOf(s.ge), b = bodyOf(s.ge);
    if (h === b && (h === 3 || h === 7)) { const l = rollLook(s.ge.sex ?? 0, [h]); s.ge.head = l.head; s.ge.body = l.body; n++; }
  }
  return n;
}
export function childGenes(a, b) {
  const mom = (a.sex ?? 1) === 1 ? a : b, dad = mom === a ? b : a;
  const mut = (v, s, lo, hi) => clamp(v + (Math.random() < 0.04 ? rnd(-0.6, 0.6) : rnd(-s, s)), lo, hi);
  const mix = (k) => (Math.random() < 0.5 ? a[k] : b[k]);
  const rx = {};
  for (const k of ["eat", "use", "flee", "rest", "mate"]) rx[k] = mut(Math.random() < 0.5 ? (a.rx?.[k] ?? 1) : (b.rx?.[k] ?? 1), 0.2, 0, 4);
  const g = fromGenome(childGenome(genomeOf(mom), genomeOf(dad)), {
    temp: mut(mix("temp") ?? 1, 0.1, 0.2, 2.5), lr: mut(mix("lr") ?? 0.01, 0.003, 0.0005, 0.06), rx,
    skin: Math.random() < 0.05 ? Math.floor(Math.random() * 4) : (mix("skin") ?? 0),
    hair: Math.random() < 0.05 ? Math.floor(Math.random() * 6) : (mix("hair") ?? 0),
    iw: NN.mutateWeights(a.iw, b.iw),
  });
  const look = rollLook(g.sex ?? 0, [headOf(a), bodyOf(a), headOf(b), bodyOf(b)]);
  g.head = look.head; g.body = look.body;
  return g;
}

// ---------------------------------------------------------------------
//  Создание души
// ---------------------------------------------------------------------
export class Soul {
  constructor(o) { Object.assign(this, o); }

  static create({ x, y, z, age = 0, genes = null, parents = [] }) {
    const ge = genes || randomGenes();
    const s = new Soul({
      id: M.nextId++, name: genName(), gen: parents.length ? Math.max(...parents.map((p) => p.gen || 1)) + 1 : 1,
      age, x, y, z, dir: Math.floor(Math.random() * 4), hp: 20, hunger: 0.3, fatigue: 0, breath: 20,
      inv: {}, sel: null, ge, brain: { w: Float32Array.from(ge.iw), ctx: new Float32Array(NN.NH) },
      par: parents.map((p) => p.id), parNames: parents.map((p) => p.name), kids: [], kin: parents.map((p) => p.id),
      mem: [], th: "...", said: [], heard: -1, heardAge: 99, heardFrom: null,
      stats: { kills: 0, beasts: 0, shades: 0, gifts: 0, got: 0, crafts: 0, placed: 0, broken: 0, cmds: 0, kids: 0, ate: 0 },
      known: {}, visit: [], act: new Float32Array(NN.NM), pain: 0, rAcc: 0, lastR: 0, mood: 0,
      mate: null, preg: null, brk: null, lastAttacker: null, born: M.year, tr: null, lastA: 12,
      mana: 0, shield: 0, books: [], utt: [], readQ: [],
      royal: parents.some((p) => p.royal || p.id === GOD_ID),
    });
    M.souls.set(s.id, s);
    M.maxGen = Math.max(M.maxGen, s.gen);
    archive(s);
    return s;
  }

  // мужское тело сильнее и агрессивнее, женское — бережнее; гены те же, выражение разное
  str() { return this.sex() === 0 ? 1.25 : 0.7; }
  agr() { return clamp((this.ge.agr ?? 0.5) * (this.sex() === 0 ? 1.3 : 0.45), 0, 1); }
  cou() { return clamp((this.ge.cou ?? this.ge.agr ?? 0.5) * (this.sex() === 0 ? 1.2 : 0.6), 0, 1); }
  maxMana() { return 5 + (this.ge.mag ?? 0.5) * 25; }
  sex() { return this.ge.sex ?? 0; }
  remember(t) { this.mem.push(`[${Math.floor(M.year)}] ${t}`); if (this.mem.length > 10) this.mem.shift(); }
  isInfant() { return this.age < 1; }
  isChild() { return this.age < 12; }
  stage() { return this.age < 1 ? 0 : this.age < 12 ? 1 : this.age < this.ge.life * 0.8 ? 2 : 3; }

  give(item, n = 1) {
    this.inv[item] = Math.min(64, (this.inv[item] || 0) + n); // больше стопки не унести
    if (!this.sel) this.sel = item;
    if (!this.known[item]) { this.known[item] = 1; this.rAcc += 0.5 * this.ge.cur; this.th = `Что это? ${cap(ITEM_RU[item])}...`; }
  }
  take(item, n = 1) {
    if ((this.inv[item] || 0) < n) return false;
    this.inv[item] -= n;
    if (this.inv[item] <= 0) { delete this.inv[item]; if (this.sel === item) this.sel = Object.keys(this.inv)[0] || null; }
    return true;
  }
  hurt(dmg, attacker, cause) {
    if (this.inv.iron_armor) dmg *= 0.6; else if (this.inv.leather_armor) dmg *= 0.8;
    if (this.shield > 0) dmg *= 0.5;
    this.hp -= dmg; this.pain += dmg;
    if (attacker) this.lastAttacker = attacker.id;
    this.deathCause = cause;
    this.deathBy = attacker;
  }
}
const cap = (s) => s[0].toUpperCase() + s.slice(1);
// архив людей для родословной (живые и умершие)
export function archive(s, extra) {
  const r = M.people[s.id] || (M.people[s.id] = { n: s.name, x: s.ge.sex ?? 0, p: s.par.slice(), b: Math.floor(s.born ?? M.year), g: s.gen });
  r.n = s.name;
  if (extra) Object.assign(r, extra);
  const ids = Object.keys(M.people);
  if (ids.length > 4000) for (const id of ids.slice(0, ids.length - 4000)) if (!M.souls.has(+id)) delete M.people[id];
}

// ---------------------------------------------------------------------
//  Органы чувств → входы мозга
// ---------------------------------------------------------------------
function rel(s, tx, tz) {
  const dx = tx - s.x, dz = tz - s.z, d = Math.hypot(dx, dz) || 1;
  const [fx, fz] = DIRS[s.dir];
  return [(dx * fx + dz * fz) / d, (dx * -fz + dz * fx) / d, 1 / (1 + d)];
}
function nearest(s, list, maxD, filter) {
  let best = null, bd = maxD;
  for (const o of list) {
    if (o === s || (filter && !filter(o))) continue;
    const d = Math.abs(o.x - s.x) + Math.abs(o.z - s.z) + Math.abs(o.y - s.y) * 0.5;
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
function foodSpot(s) {
  let best = null, bd = 20;
  for (const [i, t] of Z.bushes) if (t === 0) { const x = i % W, z = Math.floor(i / W) % D; const d = Math.abs(x - s.x) + Math.abs(z - s.z); if (d < bd) { bd = d; best = [x, z]; } }
  for (const [i, st] of Z.crops) if (st >= 7) { const x = i % W, z = Math.floor(i / W) % D; const d = Math.abs(x - s.x) + Math.abs(z - s.z); if (d < bd) { bd = d; best = [x, z]; } }
  return best;
}
function cellFeat(t, i, out, o) {
  out[o] = solid(t) ? 1 : 0;
  out[o + 1] = (t === T.LOG || t === T.PLANKS || t === T.LEAVES) ? 1 : 0;
  out[o + 2] = (t === T.STONE || t === T.COBBLE || t === T.COAL || t === T.IRON) ? 1 : 0;
  out[o + 3] = (t === T.BUSH && Z.bushes.get(i) === 0) || (t === T.CROP && Z.crops.get(i) >= 7) ? 1 : 0;
  out[o + 4] = t === T.WATER ? 1 : 0;
}
export function front(s) { const [dx, dz] = DIRS[s.dir]; return [s.x + dx, s.y, s.z + dz]; }
function whoAt(list, x, y, z) { return list.find((o) => o.x === x && o.z === z && Math.abs(o.y - y) <= 1); }

function sense(s, souls) {
  const v = new Float32Array(NN.NIN);
  const night = isNight();
  v[0] = s.hunger; v[1] = s.fatigue; v[2] = s.hp / 20; v[3] = Math.min(1, s.pain / 5);
  v[4] = night ? 1 : 0; v[5] = lit(s.x, s.y, s.z) ? 1 : 0; v[6] = sheltered(s.x, s.y, s.z) ? 1 : 0; v[7] = s.isChild() ? 1 : 0;
  const [fx, fy, fz] = front(s);
  cellFeat(get(fx, fy, fz), I(fx, fy, fz), v, 8);
  cellFeat(get(fx, fy + 1, fz), I(fx, fy + 1, fz), v, 13);
  cellFeat(get(fx, fy - 1, fz), I(fx, fy - 1, fz), v, 18);
  const fs = whoAt(souls, fx, fy, fz);
  v[23] = fs && fs !== s ? 1 : 0;
  v[24] = whoAt(Z.beasts, fx, fy, fz) ? 1 : 0;
  v[25] = get(fx, fy, fz) === T.FIRE || get(fx, fy, fz) === T.LAVA || whoAt(Z.shades, fx, fy, fz) || whoAt(Z.mobs, fx, fy, fz) || whoAt(Z.beasts.filter((b) => KINDS[b.kind || 0].predator), fx, fy, fz) ? 1 : 0;
  v[26] = fs && s.kin.includes(fs.id) ? 1 : 0;
  const f = foodSpot(s); if (f) v.set(rel(s, f[0], f[1]), 27);
  // взрослый чувствует ближайшего взрослого другого пола, остальные — просто ближайшего человека
  const mateC = !s.isChild() ? nearest(s, souls, 24, (q) => !q.isChild() && q.sex() !== s.sex()) : null;
  const o = mateC || nearest(s, souls, 16, (q) => !q.isInfant() || s.kids.includes(q.id)); if (o) v.set(rel(s, o.x, o.z), 30);
  s._mateNear = mateC ? v[32] : 0;
  const sh = nearest(s, [...Z.shades, ...Z.mobs], 12); if (sh) v.set(rel(s, sh.x, sh.z), 33);
  const b = nearest(s, [...Z.beasts, ...Z.prey], 16); if (b) v.set(rel(s, b.x, b.z), 36);
  const inv = s.inv;
  let food = 0; for (const k in FOOD) food += inv[k] || 0;
  v[39] = Math.min(1, food / 5); v[40] = Math.min(1, ((inv.wood || 0) + (inv.planks || 0)) / 8); v[41] = Math.min(1, (inv.stone || 0) / 8);
  v[42] = Math.min(1, ((inv.seeds || 0) + (inv.sapling || 0)) / 4); v[43] = inv.iron_sword ? 1 : inv.stone_sword ? 0.7 : inv.wooden_sword || inv.stone_tool ? 0.4 : 0; v[44] = Math.min(1, ((inv.torch || 0) + (inv.coal || 0)) / 4);
  v[45] = s.sel && FOOD[s.sel] ? 1 : 0; v[46] = s.sel && (PLACE[s.sel] !== undefined || s.sel === "seeds" || s.sel === "sapling") ? 1 : 0;
  v[47] = s.sel && RECIPES.some((r) => r.in[s.sel]) ? 1 : 0;
  if (s.heardAge <= 2 && s.heard >= 0) v[48 + s.heard] = 1;
  const sd = s.said.filter((x) => x >= 0);
  v[64] = sd.length ? (sd[sd.length - 1] + 1) / (NSYM + 1) : 0;
  v[65] = sd.length > 1 ? (sd[sd.length - 2] + 1) / (NSYM + 1) : 0;
  v[66] = !s.isChild() && souls.some((q) => q !== s && !q.isChild() && q.sex() !== s.sex() && Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 1 && Math.abs(q.y - s.y) <= 1) ? 1 : 0;
  const god = nearest(s, Z.gods, 12); if (god) v.set(rel(s, god.x, god.z), 67);
  v[70] = s.mana / s.maxMana();
  v[71] = get(fx, fy, fz) === T.LECTERN ? 1 : 0;
  v[23] = Math.max(v[23], s.spouse != null && fs && fs.id === s.spouse ? 1 : 0);
  return v;
}

// ---------------------------------------------------------------------
//  Один шаг жизни
// ---------------------------------------------------------------------
export function soulStep(s, souls, byId, lazy = false) {
  // позы и взгляд живут только пока идёт действие жены (task.act)
  if ((s.pose || s.lookAt || s.anim) && !(s.task && !s.task.done && s.task.act)) { s.pose = 0; s.poseAt = null; s.lookAt = false; s.anim = 0; }
  s.age += 1 / YEAR;
  s.mana = Math.min(s.maxMana(), (s.mana || 0) + 0.01 + (s.ge.mag ?? 0.5) * 0.02);
  if (s.shield > 0) s.shield--;
  // тело
  // малыши до 4 лет — при матери (или родных): их носят, водят за руку и кормят
  if (s.age < 4) {
    const mom = s.par.map((pid) => byId.get(pid)).find((p) => p && p.sex() === 1 && p.hp > 0);
    // младенца носят на руках: мать, а если её нет — родные (сначала женщины)
    let carrier = mom;
    if (!carrier) {
      const kin = souls.filter((o) => o !== s && o.hp > 0 && !o.isChild() && (s.kin.includes(o.id) || o.kids.some((k) => s.par.includes(k)) || s.par.some((p) => o.kin.includes(p))));
      carrier = kin.sort((a, b) => (b.sex() - a.sex()) || (Math.abs(a.x - s.x) + Math.abs(a.z - s.z)) - (Math.abs(b.x - s.x) + Math.abs(b.z - s.z)))[0];
    }
    if (carrier) { s.x = carrier.x; s.y = carrier.y; s.z = carrier.z; s.dir = carrier.dir; }
    const parentNear = !!carrier;
    const nursing = !!mom && s.age < 2; // грудью — до двух лет
    let fed = nursing;
    if (!nursing && carrier && s.hunger > 0.4) {
      const f = ["berries", "cooked_meat", "bread", "apple", "wheat", "meat"].find((k) => carrier.inv[k]);
      if (f) { carrier.take(f); s.hunger = Math.max(0, s.hunger - 0.35); carrier.rAcc += 0.05 * carrier.ge.att; }
    }
    if (!nursing && carrier) fed = s.hunger < 0.4;
    s.hunger = clamp(s.hunger + (nursing ? -0.004 : fed ? 0 : HUNGER_BABY), 0, 1);
    if (!nursing && s.hunger > 0.4 && Object.keys(FOOD).some((k) => s.inv[k])) eat(s); // у самого есть еда — ест сам
    if (nursing) { mom.hunger = Math.min(1, mom.hunger + 0.0005); mom.rAcc += 0.01 * mom.ge.att; }
    if (s.hunger >= 1) s.hurt(0.05, null, "famine");
    s.th = parentNear ? "Тепло... рядом кто-то родной." : s.hunger > 0.6 ? "Плачет от голода." : "Спит.";
    return;
  }
  s.hunger = clamp(s.hunger + (s.isChild() ? HUNGER_CHILD : HUNGER_ADULT) * (s.preg ? 1.25 : 1), 0, 1);
  if (s.wife) {
    if (s.hunger > 0.85 && !s.hungerWarned && Z.step - (s.warnAt ?? -1e9) >= WARN_EVERY) { s.hungerWarned = true; s.warnAt = Z.step; if (hooks.onWarn) hooks.onWarn(`§e${s.name} очень голодна.`); }
    else if (s.hunger < 0.5) s.hungerWarned = false;
  }
  s.fatigue = clamp(s.fatigue + 1 / 420, 0, 1);
  if (s.hunger >= 1) s.hurt(0.05, null, "famine");
  // безусловный рефлекс: сильный голод + еда в руках = съесть
  if (s.hunger > 0.6 && Object.keys(FOOD).some((k) => s.inv[k])) eat(s);
  // врождённое: накормить голодного родного рядом (детей — в первую очередь), если у самого есть запас
  if (!s.isChild() && Z.step % 10 === 0) {
    const stock = Object.keys(FOOD).filter((k) => s.inv[k]);
    const total = stock.reduce((a, k) => a + s.inv[k], 0);
    if (total > 2 && s.hunger < 0.7) {
      const kinOf = (o) => s.kids.includes(o.id) || o.id === s.spouse || s.kin.includes(o.id) || (o.par || []).some((p) => s.kin.includes(p));
      const o = souls.find((o) => o !== s && !o.isInfant() && o.hunger > (o.isChild() ? 0.5 : 0.75) && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) <= 6 && kinOf(o) && !Object.keys(FOOD).some((k) => o.inv[k]));
      if (o && Math.random() < 0.4 + 0.5 * (s.ge.emp ?? 0.5)) {
        const f = stock[0]; s.take(f); o.give(f); s.stats.gifts = (s.stats.gifts || 0) + 1; s.rAcc += 0.1 * (s.ge.emp ?? 0.5);
        if (o.hunger > 0.6) eat(o);
        first("share", `${s.name} поделился едой с голодным ${o.isChild() ? "ребёнком" : "родным"} — ${o.name}.`);
      }
    }
  }
  const here = get(s.x, s.y, s.z);
  if (here === T.FIRE) { s.hurt(2, null, "fire"); s.th = "Горю!"; }
  else if (here === T.LAVA) { s.hurt(6, null, "fire"); s.th = "Жжёт!"; }
  if (get(s.x, s.y + 1, s.z) === T.WATER) {
    // рефлекс: под водой — всплыть к воздуху
    const up = get(s.x, s.y + 2, s.z);
    if (s.y + 2 < 24 && (up === T.WATER || up === T.AIR)) { s.y++; s.th = "Воздуха!.."; }
    s.breath--; if (s.breath < 0) s.hurt(1, null, "drown");
  } else s.breath = 20;
  if (s.age > s.ge.life) s.hurt(0.03, null, "age");
  if (s.ge.sick && Math.random() < 0.0004) { s.hurt(1, null, "disease"); s.th = "Что-то болит внутри..."; }
  // беременность: при голоде, ранах и болезни плод может погибнуть
  if (s.preg) {
    const early = Z.step - (s.preg.start ?? Z.step) < YEAR * 0.25;
    const risk = (early ? 0.00006 : 0.00002) + (s.hunger > 0.9 ? 0.0004 : 0) + (s.hp < 6 ? 0.0006 : 0) + (s.ge.sick ? 0.0001 : 0);
    if (Math.random() < risk) {
      s.preg = null; s.rAcc -= 3 * s.ge.att; s.th = "Я потеряла ребёнка...";
      s.remember("Я потеряла ребёнка."); M.miscarriages = (M.miscarriages || 0) + 1;
      first("miscarriage", `${s.name} потеряла нерождённого ребёнка.`);
    }
  }

  // ---- ощущения → награда (влечения) ----
  const g = s.ge;
  const night = isNight();
  const near = souls.filter((o) => o !== s && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) <= 4);
  const sens = sense(s, souls);
  let raw = s.rAcc;
  // врождённое: голодному приятно, когда запах еды усиливается
  const smell = sens[29];
  if (s.smell !== undefined) raw += (smell - s.smell) * 3 * s.hunger * (0.3 + g.food);
  s.smell = smell;
  // врождённое: взрослому приятно приближаться к человеку другого пола (сила — от гена близости)
  if (s._mateNearPrev !== undefined && s._mateNear && s._mateNearPrev) raw += (s._mateNear - s._mateNearPrev) * 3 * g.lib * (1 - s.hunger * 0.5);
  s._mateNearPrev = s._mateNear;
  raw -= s.hunger * s.hunger * 0.04 * (0.3 + g.food);
  const mother = s.preg || s.kids.some((k) => { const c = byId.get(k); return c && c.isInfant(); });
  raw -= s.pain * 0.5 * (0.2 + g.pain) * (mother ? 2 : 1) * (s.sex() === 1 ? 1.3 : 1);
  raw -= s.fatigue * s.fatigue * 0.025;
  if (night && !lit(s.x, s.y, s.z) && !sheltered(s.x, s.y, s.z)) raw -= 0.035 * g.fear;
  raw += near.length ? 0.012 * g.soc : -0.012 * g.soc;
  if (near.some((o) => s.kin.includes(o.id))) raw += 0.02 * g.att;
  if (s.spouse != null) { if (near.some((o) => o.id === s.spouse)) raw += 0.025 * g.att; }
  if ((Z.step + s.id) % 40 === 0) for (const o of near) {
    if (o.isInfant()) continue;
    if (!s.isInfant() && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) <= 3 && (s.metAt || 0) + 100 < Z.step && Math.random() < 0.4 && !(s.task && BUSY.has(s.task.k))) passBy(s, o);
    bump(s, o.id, { f: 0.4 * (0.3 + g.soc) + (s.kin.includes(o.id) ? 0.3 : 0), l: !s.isChild() && !o.isChild() && o.sex() !== s.sex() && !s.kin.includes(o.id) ? 0.35 * g.lib : 0 });
  }
  if ((Z.step + s.id) % 240 === 0) { relDecay(s); if (s.annoyed) s.annoyed = Math.max(0, s.annoyed - 240); divorceCheck(s); }
  if (s.annoyed > 0) s.annoyed--;
  if ((s.royal || M.god?.spouse === s.id) && !(s.wife && relOf(s, GOD_ID).r >= 40) && Z.gods.some((q) => Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 4)) raw += 0.02 * g.att;
  let emp = 0;
  for (const o of near) emp += o.lastR;
  const r = raw + (near.length ? g.emp * 0.35 * emp / near.length : 0);
  s.lastR = raw; s.rAcc = 0; s.pain *= 0.5;
  s.mood = s.mood * 0.97 + r * 0.03;

  // чтение: книга звучит в голове, звук за звуком
  if (s.readQ && s.readQ.length) { s.heard = s.readQ.shift(); s.heardAge = 0; s.heardFrom = -2; }
  // ---- умение: продолжаем начатое; решаем заново, когда дело закончено или случилась беда ----
  s.decR = (s.decR || 0) + r;
  s.heardAge++;
  const threat = threatNear(s, souls, 5);
  const urgent = threat && s.task && s.task.k !== SK.FIGHT && s.task.k !== SK.FLEE;
  // врождённое: сильный голод будит и отрывает от любого дела, кроме поисков еды (приказы Вождя — при самом сильном)
  if (s.task && !s.task.done && s.hunger > 0.7 && !Object.keys(FOOD).some((k) => s.inv[k]) && ![SK.FORAGE, SK.EAT, SK.HUNT, SK.FARM, SK.FLEE, SK.FIGHT].includes(s.task.k) && (s.hunger > 0.9 || (!s.task.act && !s.task.ordered))) s.task.done = true;
  if (s.task && !s.task.done && !urgent && s.task.t < 400) {
    s.task.t++;
    runSkill(s, s.task, souls, byId);
    if (Z.step % 20 === 0) think(s, r, night);
    return;
  }
  if (lazy && (Z.step & 1) && s.task && !urgent) { if (s.task) s.task.t++; return; }
  if (s.task && (s.task.fail || s.task.t <= 1)) s.decR -= 0.3;
  // скука: одно и то же раз за разом радует всё меньше
  if (s.task && s.task.k === s.prevK) { s.same = (s.same || 0) + 1; if (s.same > 2) s.decR -= 0.12 * (s.same - 2); } else s.same = 0;
  s.prevK = s.task?.k;
  decide(s, sens, souls, byId, near, threat);
  if (s.task) runSkill(s, s.task, souls, byId);
  think(s, r, night);
}

// Мозг выбирает умение. Врождённые склонности (характер) — стартовый толчок, опыт их перевешивает.
function decide(s, sens, souls, byId, near, threat) {
  // приказ Вождя держится, пока он его не отменит (кроме опасности и сильного голода)
  if (s.order && s.order.until && Z.step > s.order.until) s.order = null; // «побыть рядом» проходит само
  const foodInv = Object.keys(FOOD).some((k) => s.inv[k]);
  // голодная жена, у которой нет еды, не идёт за Вождём — сначала ищет еду (приказ не отменяется, он ждёт)
  const yieldOrder = s.order && s.order.k === SK.FOLLOW && s.hunger > 0.6 && !foodInv;
  if (s.order && !threat && s.hunger < 0.8 && !yieldOrder && !(s.order.k === SK.SLEEP && s.fatigue < 0.05 && !isNight())) {
    s.task = { k: s.order.k, t: 0, done: false, ordered: true, stay: s.order.stay };
    if (s.order.act) s.task.act = { ...s.order.act }; // поза/взгляд/лежание на кровати держатся, пока не отменят
    if (s.order.stay) s.hold = 200;
    return;
  }
  // жена ночью спит (если не голодна и нет опасности) — как любой человек
  if (s.wife && isNight() && !threat && s.hunger < 0.7 && !s.order) { s.task = { k: SK.SLEEP, t: 0, done: false }; return; }
  const g = s.ge, night = isNight();
  const b = new Float32Array(NN.NM);
  const hasFood = sens[39] > 0, beast = Z.prey.some((x) => Math.abs(x.x - s.x) + Math.abs(x.z - s.z) < 16);
  adoptHome(s);
  const home = s.home && M.souls.size ? s.home : null;
  const dil = g.dil ?? 0.5, child = s.isChild();
  const tN = threat ? 1 : 0;
  const foodStock = Object.keys(FOOD).reduce((a, k) => a + (s.inv[k] || 0), 0);
  b[SK.FORAGE] = 2.5 * s.hunger * (0.4 + g.food) + (foodStock < 6 ? 0.3 : -1.5) + (foodStock < 3 && !child ? 0.8 + 3 * s.hunger * s.hunger : 0); // припасов нет — запасаться пора заранее
  b[SK.EAT] = hasFood ? 4 * s.hunger * (0.5 + (g.rx?.eat ?? 1) / 3) - 1 : -5;
  b[SK.HUNT] = child ? -3 : beast ? 1.5 * s.hunger * (0.3 + s.agr()) + 0.4 * s.agr() : -3;
  b[SK.CHOP] = child ? -1 : 0.6 * dil + ((s.inv.wood || 0) + (s.inv.planks || 0) < 8 ? 0.4 : -0.6);
  b[SK.MINE] = child ? -1 : 0.4 * dil + ((s.inv.stone || 0) < 8 ? 0.3 : -0.6);
  // дом нужен, а материалов мало — сперва запасаться: дерево (и доски из него), камень
  const wantsHouse = !child && !(s.withParents && s.spouse == null) && (!s.home || (s.homeQ ?? 0) < 0.8);
  const mats = buildMaterials(s), matNeed = s.site ? 4 : 12;
  if (wantsHouse && mats < matNeed) {
    if (s.lackY == null) s.lackY = M.year;
    b[SK.CHOP] += 1.3; b[SK.MINE] += 0.9;
  } else s.lackY = null;
  b[SK.CRAFT] = canCraftAny(s) ? 0.8 + g.cur * 0.8 : -4;
  // строить тянет того, кому негде укрыться (или укрытие плохое)
  const homeQ = home ? (s.homeQ ?? 0) : 0;
  b[SK.BUILD] = child ? -3 : (0.4 + dil) * (1 - homeQ) * 2 + (night ? 0.5 : 0) * g.fear + (mats >= 8 ? 0.6 : 0);
  b[SK.SLEEP] = 3 * s.fatigue * s.fatigue * (0.5 + (g.rx?.rest ?? 1) / 3) + (night ? 1.2 * (0.3 + g.fear) : -1.5);
  b[SK.FIGHT] = tN ? 3 * s.agr() * s.cou() + (s.hp < 8 ? -2 : 0) : -4;
  b[SK.FLEE] = tN ? 2.5 * (0.3 + g.fear) * (1 - s.cou()) + (s.hp < 8 ? 2 : 0) + (s.preg ? 1.5 : 0) : -4;
  b[SK.FOLLOW] = Z.gods.length ? 0.5 * g.soc + ((s.royal || M.god?.spouse === s.id) ? 1.2 * g.att * (s.wife ? Math.max(0, 1 - relOf(s, GOD_ID).r / 60) : 1) : 0) + (s.heardFrom === -1 && s.heardAge < 30 ? 0.8 : 0) : -4;
  b[SK.SOCIAL] = 0.4 * g.soc + (s.spouse != null && M.souls.has(s.spouse) ? 0.8 * g.lib + 0.4 * g.att : 0) + (near.length ? 0.2 : 0)
    + (!child && (s.metAt || 0) + 160 < Z.step && souls.some((q) => q !== s && !q.isInfant() && Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 12) ? 0.3 + 0.5 * g.soc : 0); // давно не общался — тянет к людям
  b[SK.FARM] = child ? -2 : (s.inv.seeds || 0) > 0 || [...Z.crops.values()].some((v) => v >= 7) ? 0.5 + dil : -3;
  b[SK.LIGHT] = night && (s.inv.torch || 0) > 0 && !lit(s.x, s.y, s.z) ? 1 + g.fear : -4;
  b[SK.EXPLORE] = 0.8 * g.cur - 0.2;
  // голод — сильнейшее влечение: чем голоднее, тем меньше остального хочется
  if (s.hunger > 0.5) {
    const d = (s.hunger - 0.5) * 14;
    const ripeNear = [...Z.crops].some(([i, v]) => { if (v < 7) return false; const [x, , z] = XYZ(i); return Math.abs(x - s.x) + Math.abs(z - s.z) <= 12; });
    if (hasFood) b[SK.EAT] += d; else { b[SK.FORAGE] += d; b[SK.HUNT] += d * (0.6 + s.agr()); b[SK.FARM] += ripeNear ? d : -d; }
    // голодный ребёнок бежит к родным — у них есть еда
    if (child && !hasFood) b[SK.SOCIAL] += d * 1.2;
    for (const k of [SK.EXPLORE, SK.BUILD, SK.CHOP, SK.MINE, SK.CRAFT, SK.FOLLOW, ...(child && !hasFood ? [] : [SK.SOCIAL])]) b[k] -= d;
    if (!hasFood && s.fatigue < 0.95) b[SK.SLEEP] -= d * 1.2; // голодному не до сна, пока нет еды
  }
  // невозможное (нет еды, нет факела, нет угрозы...) — нельзя выбрать вовсе
  const NO = -100;
  if (!hasFood || s.hunger < 0.2) b[SK.EAT] = NO;
  if (!beast || child) b[SK.HUNT] = NO;
  if (!canCraftAny(s)) b[SK.CRAFT] = NO;
  if (child || !wantsHouse || (s.buildFailY != null && M.year - s.buildFailY < 0.4) || mats < matNeed - (s.site ? 1 : 4)) b[SK.BUILD] = NO; // нечем строить — сперва добыть
  if (s.wife && night) b[SK.SLEEP] += 2.5 + 3 * s.fatigue; // жена ночью ложится спать
  if (s.fatigue < 0.3 && !night) b[SK.SLEEP] = NO;
  if (s.hunger > 0.85 && !hasFood && !child) for (const k of [SK.SLEEP, SK.EXPLORE, SK.BUILD, SK.CHOP, SK.MINE, SK.CRAFT, SK.FOLLOW, SK.SOCIAL, SK.LIGHT]) b[k] = NO; // на грани голодной смерти — только еда
  if (!threat) { b[SK.FIGHT] = NO; b[SK.FLEE] = NO; }
  if (!Z.gods.length) b[SK.FOLLOW] = NO;
  if (child || !((s.inv.seeds || 0) > 0 || Z.crops.size)) b[SK.FARM] = NO;
  if (!night || !(s.inv.torch > 0) || lit(s.x, s.y, s.z)) b[SK.LIGHT] = NO;
  // мозг учится только на решениях: вся награда за время умения достаётся выбору
  const prev = s.tr;
  const tr = NN.think(s.brain, sens, b, g.temp);
  NN.learn(s.brain, prev, s.decR, tr.V, g.lr);
  s.decR = 0;
  s.tr = tr;
  s.lastA = tr.aM;
  for (let k = 0; k < NN.NM; k++) s.act[k] *= 0.98;
  s.act[tr.aM] += 0.02;
  s.task = { k: tr.aM, t: 0, done: false };
  if (child && near.length && Math.random() < 0.3) { const adult = near.find((o) => !o.isChild() && o.lastR > 0); if (adult) NN.imitate(s.brain, tr, adult.lastA, 0.02 * (0.3 + g.att + g.soc)); }
  // голос — тоже решение мозга
  if (tr.aS > 0 && !s.wife) speak(s, tr.aS - 1, souls); // жена говорит словами, а не звуками
  else {
    if (s.said.length && s.said[s.said.length - 1] !== -1) s.said.push(-1);
    if (s.utt.length) { if (hooks.onUtter) hooks.onUtter(s, s.utt); s.utt = []; }
  }
  if (s.said.length > 10) s.said.splice(0, s.said.length - 10);
}

export const CTX = ["еда", "тень", "голод", "боль", "ночь", "ты", "родной", "зверь", "хорошо", "страшно", "устал", "Бог", "дерево", "камень", "огонь", "дом", "вода", "малыш", "держи", "люблю"];
export function contexts(s, souls) {
  const c = new Set();
  const n = (list, r) => list.some((x) => x !== s && Math.abs(x.x - s.x) + Math.abs(x.z - s.z) <= r);
  const f = foodSpot(s); if (f && Math.abs(f[0] - s.x) + Math.abs(f[1] - s.z) <= 3) c.add("еда");
  if (n(Z.shades, 6) || n(Z.mobs, 6)) c.add("тень");
  if (s.hunger > 0.7) c.add("голод");
  if (s.pain > 1) c.add("боль");
  if (isNight()) c.add("ночь");
  const [fx, fy, fz] = front(s);
  const fsoul = whoAt(souls, fx, fy, fz);
  if (fsoul && fsoul !== s) { c.add("ты"); if (s.kin.includes(fsoul.id)) c.add("родной"); if (fsoul.isInfant()) c.add("малыш"); }
  if (n(Z.beasts, 4)) c.add("зверь");
  if (s.lastR > 0.15) c.add("хорошо");
  if (s.lastR < -0.15 && (n(Z.shades, 8) || n(Z.mobs, 8) || s.pain > 0.5)) c.add("страшно");
  if (s.fatigue > 0.75) c.add("устал");
  if (n(Z.gods, 6)) c.add("Бог");
  const ft = get(fx, fy, fz);
  if (ft === T.LOG || ft === T.LEAVES) c.add("дерево");
  if (ft === T.STONE || ft === T.COBBLE) c.add("камень");
  if (nearType(s.x, s.y, s.z, T.TORCH, 2)) c.add("огонь");
  if (sheltered(s.x, s.y, s.z)) c.add("дом");
  if (ft === T.WATER || get(fx, fy - 1, fz) === T.WATER) c.add("вода");
  if (s.lastGive && Z.step - s.lastGive.step < 10) c.add("держи");
  if (s.mate && Z.step - s.mate.step < 10) c.add("люблю");
  return [...c];
}
function speak(s, sym, souls) {
  s.said.push(sym);
  s.utt.push(sym);
  if (s.utt.length > 8) s.utt.shift();
  for (const o of souls) if (o !== s && Math.abs(o.x - s.x) + Math.abs(o.z - s.z) <= 6) { o.heard = sym; o.heardAge = 0; o.heardFrom = s.id; }
  // статистика языка: в какой ситуации звучит этот звук (и как часто бывает каждая ситуация вообще)
  const L = M.lang[sym] || (M.lang[sym] = { n: 0, c: {} });
  const B = M.langBase || (M.langBase = { n: 0, c: {} });
  L.n++; B.n++;
  for (const c of contexts(s, souls)) { L.c[c] = (L.c[c] || 0) + 1; B.c[c] = (B.c[c] || 0) + 1; }
  // тайные команды мира
  for (const c of M.cmds) {
    const n = c.seq.length;
    if (s.said.length < n) continue;
    let ok = true;
    for (let i = 0; i < n; i++) if (s.said[s.said.length - n + i] !== c.seq[i]) { ok = false; break; }
    if (ok) { runCommand(s, c, souls); s.said.push(-1); }
  }
}

function runCommand(s, c, souls) {
  const [fx, fy, fz] = front(s);
  const def = cmdDef(c.id);
  if ((s.mana || 0) < def.mana) { s.fatigue = Math.min(1, s.fatigue + 0.15); s.th = "Голова закружилась... сил не хватило."; return; }
  s.mana -= def.mana;
  s.stats.cmds++;
  s.known["cmd:" + c.id] = (s.known["cmd:" + c.id] || 0) + 1;
  s.rAcc += 1.5 * s.ge.cur;
  switch (c.id) {
    case "light": if (get(fx, fy, fz) === T.AIR) set(fx, fy, fz, T.TORCH); else if (get(fx, fy + 1, fz) === T.AIR) set(fx, fy + 1, fz, T.TORCH); break;
    case "heal": s.hp = Math.min(20, s.hp + 8); s.rAcc += 1; break;
    case "bloom": if (get(fx, fy, fz) === T.AIR && solid(get(fx, fy - 1, fz))) { set(fx, fy - 1, fz, T.GROUND); set(fx, fy, fz, T.BUSH); } break;
    case "smite": { const v = whoAt(souls, fx, fy, fz) || whoAt(Z.beasts, fx, fy, fz) || whoAt(Z.shades, fx, fy, fz) || whoAt(Z.mobs, fx, fy, fz); if (v && !v.wife && !(s.wife && v.ge)) { if (v.real) { if (hooks.onHitMob) hooks.onHitMob(s, v, 8); } else if (v.hurt) v.hurt(8, s, "murder"); else v.hp -= 8; } break; }
    case "stone": if (get(fx, fy, fz) === T.AIR) set(fx, fy, fz, T.COBBLE); break;
    case "water": if (get(fx, fy, fz) === T.AIR && solid(get(fx, fy - 1, fz))) set(fx, fy, fz, T.WATER); break;
    case "fire": {
      const v = whoAt(souls, fx, fy, fz) || whoAt(Z.beasts, fx, fy, fz) || whoAt(Z.shades, fx, fy, fz);
      if (v && !v.wife && !(s.wife && v.ge)) { if (v.hurt) v.hurt(5, s, "murder"); else v.hp -= 6; }
      if (s.inv.meat) { const n = s.inv.meat; s.take("meat", n); s.give("cooked_meat", n); }
      break;
    }
    case "wind": {
      const v = whoAt(souls, fx, fy, fz) || whoAt(Z.beasts, fx, fy, fz) || whoAt(Z.shades, fx, fy, fz);
      const [dx, dz] = DIRS[s.dir];
      if (v) for (let k = 0; k < 3; k++) { if (v.hurt) { if (!solid(get(v.x + dx, v.y, v.z + dz)) && !solid(get(v.x + dx, v.y + 1, v.z + dz))) { v.x += dx; v.z += dz; } } else creatureMove(v, dx, dz); }
      break;
    }
    case "shield": s.shield = 240; break;
  }
  const words = c.seq.map((i) => M.syl[i]).join("-");
  s.remember(`Я сказал «${words}»... и случилось чудо.`);
  s.th = `«${words}»?! Что это было?..`;
  if (!c.found) { c.found = true; c.by = s.name; c.y = Math.floor(M.year); chronicle(`§d${s.name} случайно произнёс «${words}» — и мир откликнулся: ${cmdDef(c.id).d}.`, true); }
  if (hooks.onCommand) hooks.onCommand(s, c, words);
}
const cmdDef = (id) => CMD_DEFS.find((d) => d.id === id);

// ---------------------------------------------------------------------
//  Действия тела (законы физики, а не поведение)
// ---------------------------------------------------------------------
const HARD = { [T.GROUND]: 1, [T.SAND]: 1, [T.GRAVEL]: 1, [T.LEAVES]: 1, [T.FARMLAND]: 1, [T.CROP]: 1, [T.BUSH]: 1, [T.SAPLING]: 1, [T.TORCH]: 1, [T.LOG]: 3, [T.PLANKS]: 2, [T.STONE]: 6, [T.COBBLE]: 6, [T.COAL]: 7, [T.IRON]: 8, [T.FURNACE]: 6, [T.GLASS]: 1, [T.DOOR]: 2, [T.BED]: 1, [T.LECTERN]: 2 };

function doAction(s, a, souls, byId) {
  const [fx, fy, fz] = front(s);
  switch (a) {
    case A_FWD: case A_LEFT: case A_RIGHT: case A_BACK:
      s.dir = (s.dir + [0, 3, 1, 2][a]) % 4;
      move(s); move(s); // шаг тела — два блока
      break;
    case A_BREAK: breakFront(s, fx, fy, fz); break;
    case A_PLACE: placeFront(s, fx, fy, fz, souls); break;
    case A_USE: useFront(s, fx, fy, fz, souls); break;
    case A_EAT: eat(s); break;
    case A_HIT: attack(s, fx, fy, fz, souls); break;
    case A_GIVE: giveFront(s, fx, fy, fz, souls); break;
    case A_CRAFT: craft(s); break;
    case A_SEL: { const keys = Object.keys(s.inv); if (keys.length) s.sel = keys[(keys.indexOf(s.sel) + 1) % keys.length]; break; }
    case A_REST: {
      const good = sheltered(s.x, s.y, s.z), bed = nearType(s.x, s.y, s.z, T.BED, 1);
      s.fatigue = Math.max(0, s.fatigue - (good && isNight() ? 1 / 30 : 1 / 80) * (bed ? 1.6 : 1));
      if (bed) first("bed", `${s.name} уснул на лежанке.`);
      if (s.hunger < 0.7) s.hp = Math.min(20, s.hp + 0.06);
      if (good && isNight()) first("shelter", `${s.name} провёл ночь под крышей, в укрытии.`);
      break;
    }
    case A_MATE: mate(s, fx, fy, fz, souls, byId); break;
    case A_WRITE: write(s); break;
  }
}

function move(s) {
  const [nx, ny, nz] = front(s);
  let ty = null;
  if (!solid(get(nx, ny, nz)) && !solid(get(nx, ny + 1, nz))) ty = ny;
  else if (solid(get(nx, ny, nz)) && get(nx, ny, nz) !== T.FENCE && !solid(get(nx, ny + 1, nz)) && !solid(get(nx, ny + 2, nz)) && !solid(get(s.x, s.y + 2, s.z))) ty = ny + 1;
  if (ty === null || !inside(nx, ty, nz)) return;
  let fall = 0;
  while (ty > 0 && !solid(get(nx, ty - 1, nz)) && get(nx, ty, nz) !== T.WATER && fall < 20) { ty--; fall++; }
  s.x = nx; s.y = ty; s.z = nz;
  if (fall > 3 && get(nx, ty, nz) !== T.WATER) s.hurt((fall - 3) * 2, null, "fall");
  // как в Minecraft: проходя сквозь спелый куст, ягоды сами собираются
  const bi = I(nx, ty, nz);
  if (get(nx, ty, nz) === T.BUSH) pickBush(s, bi);
  const key = I(nx, ty, nz);
  if (!s.visit.includes(key)) { s.visit.push(key); if (s.visit.length > 60) s.visit.shift(); s.rAcc += 0.03 * s.ge.cur; }
}

function breakFront(s, fx, fy, fz) {
  let tx = fx, ty = fy, tz = fz, t = get(fx, fy, fz);
  if (t === T.AIR || t === T.WATER) { ty = fy + 1; t = get(fx, ty, fz); }
  if (t === T.AIR || t === T.WATER) { ty = fy - 1; t = get(fx, ty, fz); }
  if (t === T.AIR || t === T.WATER || t === T.FIXED || !inside(tx, ty, tz)) return;
  if (isProt(tx, ty, tz)) { s.th = "Это построил Вождь. Трогать нельзя."; if (s.task) s.task.done = true; return; }
  if (isBuilt(tx, ty, tz)) { s.th = "Это чей-то дом. Ломать нельзя."; if (s.task) s.task.done = true; return; }
  const i = I(tx, ty, tz);
  const tool = s.inv.iron_sword ? 1 : s.inv.stone_tool ? 2 : 0;
  let need = HARD[t] || 3;
  if ((t === T.COAL || t === T.IRON) && !s.inv.stone_tool) { s.th = "Слишком твёрдое. Голыми руками не взять."; return; }
  if (tool === 2 && need > 2) need = Math.ceil(need / 3);
  if (!s.brk || s.brk.i !== i) s.brk = { i, n: 0 };
  s.brk.n++;
  s.fatigue = Math.min(1, s.fatigue + 0.003);
  if (s.brk.n < need) return;
  s.brk = null;
  const drops = {
    [T.GROUND]: () => { s.give("dirt"); if (Math.random() < 0.12) s.give("seeds"); },
    [T.FARMLAND]: () => s.give("dirt"), [T.SAND]: () => s.give("sand"), [T.GRAVEL]: () => s.give("stone"),
    [T.LEAVES]: () => { if (Math.random() < 0.1) s.give("sapling"); if (Math.random() < 0.08) s.give("apple"); },
    [T.LOG]: () => s.give("wood"), [T.PLANKS]: () => s.give("planks"),
    [T.STONE]: () => s.give("stone"), [T.COBBLE]: () => s.give("stone"),
    [T.COAL]: () => s.give("coal"), [T.IRON]: () => s.give("iron_ore"),
    [T.TORCH]: () => s.give("torch"), [T.SAPLING]: () => s.give("sapling"),
    [T.CROP]: () => { if (Z.crops.get(i) >= 7) { s.give("wheat", 2); s.give("seeds", 1 + (Math.random() < 0.5 ? 1 : 0)); } else s.give("seeds"); },
    [T.BUSH]: () => { if (Z.bushes.get(i) === 0) s.give("berries", 3); },
    [T.FURNACE]: () => s.give("furnace"), [T.GLASS]: () => { }, [T.DOOR]: () => s.give("door"), [T.BED]: () => s.give("bed"),
    [T.LECTERN]: () => { const tx_ = Z.texts.get(i); if (tx_) { s.books.push(tx_.sym); s.give("written_book"); } },
  };
  (drops[t] || (() => { }))();
  set(tx, ty, tz, T.AIR);
  // дверь и кровать — из двух блоков: ломается вся вещь, предмет один
  if (t === T.DOOR) for (const dy of [-1, 1]) if (get(tx, ty + dy, tz) === T.DOOR) set(tx, ty + dy, tz, T.AIR);
  if (t === T.BED) for (const [dx, dz] of ADJ) if (get(tx + dx, ty, tz + dz) === T.BED) { set(tx + dx, ty, tz + dz, T.AIR); break; }
  s.stats.broken++;
  if (t === T.LOG) first("wood", `${s.name} добыл дерево.`);
  if (t === T.STONE || t === T.COBBLE) first("stone", `${s.name} отколол камень.`);
}

function placeFront(s, fx, fy, fz, souls) {
  const it = s.sel;
  if (!it || !s.inv[it]) return;
  const occupied = (x, y, z) => souls.some((o) => o.x === x && o.z === z && (o.y === y || o.y + 1 === y));
  // грядку и саженец не сажают у стен дома, в дверном проёме и под крышей (физика: ростку нужен свет и место)
  const nearBuilt = () => { for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 2; dy++) if (isBuilt(fx + dx, fy + dy, fz + dz)) return true; return false; };
  if ((it === "seeds" || it === "sapling") && (nearBuilt() || !exposed(fx, fy, fz))) return;
  if (it === "seeds") {
    const b = get(fx, fy - 1, fz);
    if (get(fx, fy, fz) === T.AIR && (b === T.GROUND || b === T.FARMLAND)) {
      s.take("seeds"); set(fx, fy - 1, fz, T.FARMLAND); set(fx, fy, fz, T.CROP);
      first("plant", `${s.name} посадил семя в землю. Начало земледелия?`);
      s.stats.placed++;
    }
    return;
  }
  if (it === "sapling") {
    if (get(fx, fy, fz) === T.AIR && get(fx, fy - 1, fz) === T.GROUND) { s.take("sapling"); set(fx, fy, fz, T.SAPLING); first("tree", `${s.name} посадил дерево.`); }
    return;
  }
  if (it === "written_book") {
    if (get(fx, fy, fz) === T.AIR && !occupied(fx, fy, fz) && s.books.length) {
      s.take("written_book"); const sym = s.books.shift();
      set(fx, fy, fz, T.LECTERN); Z.texts.set(I(fx, fy, fz), { sym, by: s.name, y: Math.floor(M.year) });
      first("library", `${s.name} оставил книгу на подставке — знание можно прочесть.`);
    }
    return;
  }
  const t = PLACE[it];
  if (t === undefined) return;
  // физика: дверь вставляется только в проём в стене (по два блока вверх, с обеих сторон твёрдо), лежанка — только под крышей
  if (t === T.DOOR) {
    const gap = (yy) => (solid(get(fx + 1, yy, fz)) && solid(get(fx - 1, yy, fz))) || (solid(get(fx, yy, fz + 1)) && solid(get(fx, yy, fz - 1)));
    if (!solid(get(fx, fy - 1, fz)) || !gap(fy) || !gap(fy + 1) || get(fx, fy, fz) !== T.AIR || get(fx, fy + 1, fz) !== T.AIR) return;
  }
  if (t === T.BED && !sheltered(fx, fy, fz)) return;
  let ty = null;
  if (get(fx, fy, fz) === T.AIR && !occupied(fx, fy, fz)) ty = fy;
  else if (get(fx, fy + 1, fz) === T.AIR && !occupied(fx, fy + 1, fz)) ty = fy + 1;
  if (ty === null || !inside(fx, ty, fz)) return;
  if (t === T.TORCH && !solid(get(fx, ty - 1, fz))) return;
  if (BUILD_ITEMS.includes(it)) { if (!blockPlaceOk(fx, ty, fz)) return; Z.placed.set(protKey(fx, ty, fz), t); }
  s.take(it); set(fx, ty, fz, t);
  if (t === T.DOOR) { // поставленная прямо в руках дверь — тоже из двух блоков, створкой вдоль стены
    const f = solid(get(fx + 1, ty, fz)) || solid(get(fx - 1, ty, fz)) ? 1 : 0;
    Z.look.set(protKey(fx, ty, fz), { k: "door", half: 0, f });
    if (get(fx, ty + 1, fz) === T.AIR) { set(fx, ty + 1, fz, T.DOOR); Z.look.set(protKey(fx, ty + 1, fz), { k: "door", half: 1, f }); }
  }
  s.stats.placed++;
  if (t === T.TORCH) first("torch", `${s.name} поставил факел — свет во тьме.`);
  else if (t === T.DOOR) first("door", `${s.name} поставил дверь.`);
  else if (t === T.FURNACE) first("furnace_place", `${s.name} сложил печь.`);
  else first("build", `${s.name} поставил ${ITEM_RU[it]} своими руками.`);
}

// ---- видимая жизнь: встреча двух людей (разворот лицом, реплика над головой, чат рядом с игроком) ----
const BUSY = new Set([SK.FIGHT, SK.FLEE]);
function sayTo(s, o, kind, souls) {
  const L = socialLine(s, o, kind);
  if (!L) return;
  s.th = L.line; s.thHold = Z.step + 18;
  if (hooks.onSocial) hooks.onSocial(s, o, L.line, L);
}
function startMeet(s, o, kind) {
  // собеседник останавливается, если не занят чем-то важным
  const t = o.task;
  const free = o.hp > 5 && !o.order && !(o.hold > 0) && !o.preg && o.hunger < 0.85 && !o.isInfant() && !(o.pose || o.lookAt) && !(t && !t.done && (t.act || t.stay || BUSY.has(t.k)));
  if (free) { o.task = { k: SK.SOCIAL, t: 0, done: false, meetWith: s.id }; o.talkWith = s.id; o.talkUntil = Z.step + 3; face(o, s.x, s.z); }
  sayTo(s, o, kind);
}
// мимоходом: двое сблизились — кивнули друг другу, не останавливаясь
function passBy(s, o) {
  s.metAt = Z.step;
  if (Math.random() < 0.5) sayTo(s, o, "pass");
}

function useFront(s, fx, fy, fz, souls) {
  const i = I(fx, fy, fz), t = get(fx, fy, fz);
  if (t === T.BUSH && pickBush(s, i)) return;
  if (t === T.CROP && harvestAt(s, fx, fy, fz)) return;
  if (t === T.LECTERN && Z.texts.get(i)) {
    s.readQ = Z.texts.get(i).sym.slice();
    s.rAcc += 0.3 * s.ge.cur;
    first("reading", `${s.name} прочёл книгу, написанную ${Z.texts.get(i).by}.`);
    return;
  }
  const o = whoAt(souls, fx, fy, fz);
  if (o && o !== s) {
    // прикосновение: объятие, ласка — или ничего, зависит от того, кто это чувствует
    s.rAcc += 0.08 * s.ge.soc; o.rAcc += 0.08 * o.ge.soc;
    if (o.isInfant()) { o.hunger = Math.max(0, o.hunger - 0.02); }
  }
}

// собрать ягоды с кустов (как в Minecraft) и убрать спелые колосья
function pickBush(s, i) {
  if (Z.bushes.get(i) !== 0) return false;
  s.give("berries", 3); Z.bushes.set(i, 80); Z.dirty.add(i); first("gather", `${s.name} собрал ягоды.`);
  s.foodAt = [s.x, s.z];
  return true;
}
function harvestAt(s, x, y, z) {
  if (get(x, y, z) !== T.CROP || !(Z.crops.get(I(x, y, z)) >= 7)) return false;
  s.give("wheat", 2); s.give("seeds", 1 + (Math.random() < 0.5 ? 1 : 0)); set(x, y, z, T.AIR);
  first("harvest", `${s.name} собрал урожай пшеницы.`);
  s.foodAt = [s.x, s.z];
  return true;
}
// цель, до которой не добраться, не выбирается заново ~300 шагов
const isBad = (s, key) => !!s.bad && (s.bad[key] || 0) > Z.step;
const markBad = (s, key) => { s.bad = s.bad || {}; for (const k of Object.keys(s.bad)) if (s.bad[k] <= Z.step) delete s.bad[k]; s.bad[key] = Z.step + 300; };

// съесть конкретную еду (подарок Вождя): кладёт в инвентарь и сразу ест
export function eatGift(s, it) {
  if (!FOOD[it]) return false;
  s.give(it, 1);
  const keep = s.sel; s.sel = it; eat(s); if (keep && s.inv[keep]) s.sel = keep;
  return true;
}
function eat(s) {
  let it = s.sel && FOOD[s.sel] && s.inv[s.sel] ? s.sel : Object.keys(FOOD).find((k) => s.inv[k]);
  if (!it) return;
  s.take(it);
  const before = s.hunger;
  s.hunger = Math.max(0, s.hunger - FOOD[it]);
  s.rAcc += (before - s.hunger) * 4 * (0.3 + s.ge.food);
  s.stats.ate++;
  if (it === "elixir") s.mana = s.maxMana();
  if (it === "cooked_meat") first("eat_cooked", `${s.name} попробовал жареное мясо.`);
}

function attack(s, fx, fy, fz, souls) {
  let wpn = 0;
  for (const [k, v] of Object.entries(WEAPON)) if (s.inv[k] && v > wpn) wpn = v;
  const dmg = (1 + wpn) * s.str() * (s.isChild() ? 0.5 : 1) * (s.preg ? 0.6 : 1);
  if (wpn >= 2) first("weapon", `${s.name} впервые ударил оружием.`);
  const god = whoAt(Z.gods, fx, fy, fz);
  if (god && s.wife) return; // жена на мужа руку не поднимает
  if (god) {
    s.rAcc += dmg * 0.4 * s.agr();
    if (hooks.onHitGod) hooks.onHitGod(s, god, dmg);
    first("defy", `${s.name} поднял руку на Бога.`);
    return;
  }
  const o = whoAt(souls, fx, fy, fz);
  if (o && o.wife && o !== s) { s.th = "Это жена Вождя. Тронуть её — навлечь гнев Бога."; return; } // жена Вождя неприкосновенна
  if (o && o !== s && s.wife) { s.th = "Я не стану поднимать руку на человека."; return; } // жена Вождя не убивает
  if (o && o !== s) {
    o.hurt(dmg, s, "murder");
    bump(o, s.id, { t: -15, r: 20, f: -5 });
    s.rAcc += dmg * 0.4 * s.agr();
    s.lastHit = o.id;
    first("violence", `${s.name} ударил ${o.name}. Первое насилие среди людей.`);
    return;
  }
  const b = whoAt(Z.beasts, fx, fy, fz);
  if (b) {
    b.hp -= dmg; s.rAcc += dmg * 0.2 * s.agr();
    if (b.hp <= 0) {
      const K = KINDS[b.kind || 0];
      if (K.meat) s.give("meat", K.meat);
      if (K.hide) s.give("hide", K.hide);
      s.stats.beasts++;
      if (K.predator) first("wolf", `${s.name} убил волка.`);
      else first("hunt", `${s.name} убил зверя (${K.name}) и добыл мясо.`);
    } else if (KINDS[b.kind || 0].predator) s.hurt(2, null, "wolf"); // волк огрызается
    return;
  }
  const prey = whoAt(Z.prey, fx, fy, fz);
  if (prey) { s.rAcc += dmg * 0.2 * s.agr(); if (hooks.onHitMob) hooks.onHitMob(s, prey, dmg); return; }
  const mob = whoAt(Z.mobs, fx, fy, fz);
  if (mob) { s.rAcc += dmg * 0.2 * s.agr(); if (hooks.onHitMob) hooks.onHitMob(s, mob, dmg); first("monster", `${s.name} ударил чудовище из внешнего мира.`); return; }
  const sh = whoAt(Z.shades, fx, fy, fz);
  if (sh) { sh.hp -= dmg; s.rAcc += dmg * 0.2 * s.agr(); if (sh.hp <= 0) { s.stats.shades++; first("shade", `${s.name} одолел тень.`); } }
}

function giveFront(s, fx, fy, fz, souls) {
  const o = whoAt(souls, fx, fy, fz);
  if (!o || o === s || !s.sel || !s.inv[s.sel]) return;
  const it = s.sel;
  s.take(it); o.give(it);
  o.rAcc += 0.3 * o.ge.soc + (FOOD[it] && o.hunger > 0.5 ? 0.5 : 0);
  bump(o, s.id, { f: 3, t: 2, l: o.sex() !== s.sex() ? 1 : 0 });
  s.stats.gifts++; o.stats.got++;
  o.remember(`${s.name} подарил мне ${ITEM_RU[it]}.`);
  // обмен: если другой недавно дал что-то этому — это сделка
  s.lastGive = { to: o.id, item: it, step: Z.step };
  if (o.lastGive && o.lastGive.to === s.id && Z.step - o.lastGive.step <= 12) {
    const key = `${o.lastGive.item}→${it}`;
    M.trade[key] = (M.trade[key] || 0) + 1;
    first("trade", `${o.name} и ${s.name} обменялись: ${ITEM_RU[o.lastGive.item]} на ${ITEM_RU[it]}. Первая сделка.`);
    o.lastGive = null;
  }
  first("gift", `${s.name} отдал ${ITEM_RU[it]} — ${o.name}. Первый подарок.`);
}

function craft(s) {
  if (!s.sel) return;
  const nearFire = nearType(s.x, s.y, s.z, T.TORCH, 2) || nearType(s.x, s.y, s.z, T.FURNACE, 2);
  const nearFurnace = nearType(s.x, s.y, s.z, T.FURNACE, 2);
  for (const r of RECIPES) {
    if (!r.in[s.sel]) continue;
    if (r.furnace && !nearFurnace) continue;
    if (r.fire && !nearFire) continue;
    const ins = { ...r.in };
    if (r.fireFree && nearFire) delete ins[r.fireFree]; // мясо жарится у огня
    if (!Object.entries(ins).every(([k, n]) => (s.inv[k] || 0) >= n)) continue;
    for (const [k, n] of Object.entries(ins)) s.take(k, n);
    for (const [k, n] of Object.entries(r.out)) s.give(k, n);
    s.stats.crafts++;
    if (!s.known["r:" + r.id]) { s.known["r:" + r.id] = 1; s.rAcc += 1.2 * s.ge.cur; s.remember(`Я научился делать ${RECIPE_RU[r.id]}!`); }
    first("craft:" + r.id, `${s.name} изобрёл ${RECIPE_RU[r.id]}.`);
    return;
  }
}

// ---------------------------------------------------------------------
//  Биология размножения
// ---------------------------------------------------------------------
const frac = (x) => x - Math.floor(x);
// Цикл женщины: ~месяц; плодные дни — около пятой части цикла
export function cyclePhase(s) { return frac(s.age * 12 + (s.id % 97) * 0.0371); }
export function fertility(s) {
  const f = s.ge.fert ?? 1;
  if (s.sex() === 1) {
    const meno = 44 + f * 6;
    if (s.age < 14 || s.age > meno || s.preg) return 0;
    const ph = cyclePhase(s);
    if (ph < 0.4 || ph > 0.62) return 0;
    let k = f;
    if (s.kids.some((id) => { const c = M.souls.get(id); return c && c.isInfant(); })) k *= 0.25; // кормящая мать редко зачинает
    if (s.hunger > 0.8) k *= 0.3; // при голоде цикл сбивается
    if (s.age > meno - 6) k *= 0.5;
    return k;
  }
  if (s.age < 14) return 0;
  return f * (s.age > 55 ? Math.max(0.1, 1 - (s.age - 55) / 30) : 1);
}
function conceive(mom, dad, dadInfo) {
  let chance = 0.35 * fertility(mom) * fertility(dad) * (M.flags.conceiveMul ?? 1);
  if ((mom.contra ?? 0) > Z.step) chance *= 0.03; // травяной отвар
  if (Math.random() >= chance) return false;
  const tw = Math.random(), tp = 0.01 + 0.015 * (mom.ge.twins || 0);
  const ge = childGenes(mom.ge, dad.ge);
  const twin = tw < 0.004 ? { ...ge, iw: Float32Array.from(ge.iw) } : tw < tp ? childGenes(mom.ge, dad.ge) : null; // однояйцевые / разнояйцевые
  mom.preg = { due: Z.step + Math.round(YEAR * (M.flags.pregMonths ?? 9) / 12), start: Z.step, other: dadInfo.id, otherName: dadInfo.name, otherGen: dadInfo.gen, ge, twin };
  return true;
}
// heir=true — законная жена: ребёнок наследник. heir=false — любая другая женщина: ребёнок от Вождя, но не наследник
export function conceiveWithGod(s, heir = true) {
  if (!M.god || s.preg || s.isChild() || s.sex() !== 1) return false;
  s.rAcc += 3 * s.ge.lib;
  if (!conceive(s, { ge: M.god.ge, age: 30, sex: () => 0, kids: [], hunger: 0, id: GOD_ID }, { id: GOD_ID, name: M.god.name, gen: 0 })) return false;
  if (!heir) s.preg.bastard = true;
  s.remember(heir ? "Во мне растёт дитя Бога." : "Я жду ребёнка от Вождя.");
  return true;
}
function mate(s, fx, fy, fz, souls, byId) {
  // жена Вождя принадлежит Вождю: от других мужчин она не зачинает
  // сблизиться можно с тем, кто стоит рядом (спереди, сбоку или вплотную), — предпочтительно с человеком другого пола
  const adj = souls.filter((q) => q !== s && !q.isChild() && Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 1 && Math.abs(q.y - s.y) <= 1);
  const o = adj.find((q) => q.sex() !== s.sex()) || adj[0] || whoAt(souls, fx, fy, fz);
  if (!o || o === s || s.isChild() || o.isChild()) return;
  if (s.wife || o.wife) return; // жена Вождя ни с кем, кроме Вождя
  s.mate = { id: o.id, step: Z.step };
  if (o.sex() === s.sex()) { s.rAcc += 0.5 * s.ge.lib * o.ge.soc; return; } // близость без зачатия
  // взаимность: другой тоже недавно тянулся к близости — или сам расположен к этому
  const ro = relOf(o, s.id);
  const willing = ro.r < 50 && ((o.mate && Z.step - o.mate.step <= 60) || Math.random() < (o.spouse === s.id ? 0.5 : 0.04) + o.ge.lib * 0.25 + ro.l / 160);
  bump(s, o.id, { l: 1 });
  if (willing) {
    s.rAcc += 3 * s.ge.lib; o.rAcc += 3 * o.ge.lib;
    s.mate = o.mate = null;
    bond(s, o);
    const carrier = s.sex() === 1 ? s : o, other = carrier === s ? o : s;
    if (carrier.wife) return;
    if (souls.length >= 300) return;
    if (!conceive(carrier, other, other)) return;
    if (!s.kin.includes(o.id)) s.kin.push(o.id);
    if (!o.kin.includes(s.id)) o.kin.push(s.id);
    s.remember(`Я и ${o.name}... мы стали близки.`); o.remember(`Я и ${s.name}... мы стали близки.`);
  }
}
function divorceCheck(s) {
  if (s.spouse == null || s.wife) return;
  const r = relOf(s, s.spouse);
  if (s.spouse === GOD_ID) {
    if (M.flags.wifeMayLeave === false || r.r < 85 || r.l > 15) return;
    M.god.spouse = null; s.spouse = null; s.wife = false;
    s.remember("Я ушла от Вождя. Больше не могу.");
    chronicle(`§c${s.name} ушла от Вождя.`, true);
    return;
  }
  if (r.r <= r.l + 25 || r.r < 50) return;
  const sp = M.souls.get(s.spouse);
  s.spouse = null; if (sp && sp.spouse === s.id) sp.spouse = null;
  s.remember(sp ? `Я больше не с ${sp.name}.` : "Я больше не в браке.");
  if (sp) sp.remember(`${s.name} ушёл(а) от меня.`);
  M.divorces = (M.divorces || 0) + 1;
  first("divorce", `${s.name}${sp ? " и " + sp.name : ""} разошлись — первый развод.`);
}
function bond(s, o) {
  if (s.spouse === o.id) { s.bond = (s.bond || 0) + 1; o.bond = (o.bond || 0) + 1; return; }
  const taken = (x) => x.spouse === GOD_ID || (x.spouse != null && M.souls.has(x.spouse));
  const sFree = !taken(s), oFree = !taken(o);
  bump(s, o.id, { l: 6, t: 2 }); bump(o, s.id, { l: 6, t: 2 });
  if (sFree && oFree && relOf(s, o.id).l >= 35 && relOf(o, s.id).l >= 35) {
    s.spouse = o.id; o.spouse = s.id; s.bond = 1; o.bond = 1;
    s.remember(`${o.name} теперь мой ${o.sex() === 1 ? "жена" : "муж"}.`); o.remember(`${s.name} теперь мой ${s.sex() === 1 ? "жена" : "муж"}.`);
    M.marriages = (M.marriages || 0) + 1;
    first("marriage", `${s.name} и ${o.name} стали первой супружеской парой.`);
  } else if (sFree && oFree) {
    first("lovers", `${s.name} и ${o.name} стали близки, но ещё не супруги.`);
  } else {
    // измена: близость не с супругом (одна измена этой пары в этом году считается один раз)
    const key = Math.min(s.id, o.id) + ":" + Math.max(s.id, o.id) + ":" + Math.floor(M.year);
    if (M.lastAffair === key) return;
    M.lastAffair = key;
    witnessAffair(s, o, [...M.souls.values()], (t) => chronicle(t, true));
    M.affairs = (M.affairs || 0) + 1;
    first("affair", `${s.name} и ${o.name} сблизились, хотя у кого-то из них уже есть супруг.`);
    const hurt = (x) => { const sp = M.souls.get(x.spouse); if (sp) { sp.rAcc -= 1.5 * sp.ge.att; sp.remember(`${x.name} был с другим...`); } };
    if (!sFree && s.spouse !== o.id) hurt(s);
    if (!oFree && o.spouse !== s.id) hurt(o);
  }
}

// Письмо: душа записывает в книгу то, что сама недавно говорила
function write(s) {
  if (!s.inv.book) return;
  const sym = s.said.filter((x) => x >= 0).slice(-8);
  if (!sym.length) return;
  s.take("book"); s.give("written_book"); s.books.push(sym);
  s.rAcc += 0.5 * s.ge.cur;
  first("writing", `${s.name} впервые записал свои слова в книгу.`);
}

export function births(souls, byId) {
  for (const s of souls) {
    if (!s.preg || Z.step < s.preg.due) continue;
    const p = s.preg; s.preg = null; s.lastBirth = M.year;
    for (const ge of p.twin ? [p.ge, p.twin] : [p.ge]) bornOne(s, p, ge, byId);
    if (p.twin) first("twins", `${s.name} родила двойню.`);
    // роды опасны: при голоде, ранах, болезни и в возрасте риск выше
    const risk = 0.004 + (s.hunger > 0.8 ? 0.02 : 0) + (s.hp < 8 ? 0.03 : 0) + (s.ge.sick ? 0.02 : 0) + (s.age > 40 ? 0.01 : 0) + (p.twin ? 0.01 : 0);
    if (Math.random() < risk) { s.hurt(100, null, "birth"); first("birthdeath", `${s.name} умерла при родах.`); }
  }
}
function bornOne(s, p, ge, byId) {
  {
    const other = byId.get(p.other) || { id: p.other, name: p.otherName, gen: p.otherGen, royal: p.other === GOD_ID };
    const c = Soul.create({ x: s.x, y: s.y, z: s.z, age: 0, genes: ge, parents: [s, other] });
    if (p.bastard) { c.bastard = true; c.royal = !!s.royal && !s.wife; } // ребёнок Вождя от другой женщины — не наследник
    // измена: настоящий отец — не муж. Муж (если есть) считает ребёнка своим.
    if (s.spouse != null && s.spouse !== p.other) {
      const hus = byId.get(s.spouse);
      c.presumed = s.spouse;
      if (hus) { hus.kids.push(c.id); hus.kin.push(c.id); hus.remember(`У меня родился ребёнок — ${c.name}.`); c.kin.push(hus.id); }
      M.bastards = (M.bastards || 0) + 1;
      if (!p.bastard) first("bastard", `У ${s.name} родился ребёнок не от мужа. Муж об этом не знает.`);
    }
    if (ge.sick) first("sickborn", `${c.name} родился с наследственной болезнью — её передали оба родителя.`);
    c.hunger = 0.2;
    const pd = (s.bestQ ?? -1) >= ((other.bestQ ?? -1)) ? s.bestDesign : other.bestDesign;
    if (isDesign(pd)) { c.bestDesign = cloneDesign(pd); c.bestQ = -1; }
    s.kids.push(c.id); s.kin.push(c.id); s.stats.kids++;
    if (byId.get(p.other)) { other.kids.push(c.id); other.kin.push(c.id); other.stats.kids++; }
    c.kin.push(...s.kin.filter((k) => k !== c.id).slice(-6));
    M.births++;
    s.remember(`У меня родился ребёнок — ${c.name}.`);
    s.rAcc += 2 * s.ge.att;
    if (M.births === 1) first("birth", `Родился первый ребёнок: ${c.name}, дитя ${s.name} и ${other.name}.`);
    if (p.other === GOD_ID && !p.bastard) { chronicle(`§6Родился наследник Вождя — ${c.name}, дитя ${s.name}.`, true); if (hooks.onHeirBorn) hooks.onHeirBorn(c); }
    else if (p.other === GOD_ID) { chronicle(`У ${s.name} родился ребёнок — ${c.name}. Поговаривают, он похож на Вождя.`, false); if (hooks.onBastardBorn) hooks.onBastardBorn(c, s); }
    archive(c);
    byId.set(c.id, c);
  }
}

export function deaths(souls, byId) {
  const dead = souls.filter((s) => s.hp <= 0);
  for (const s of dead) {
    M.souls.delete(s.id); byId.delete(s.id);
    const cause = s.deathCause || "unknown";
    archive(s, { d: Math.floor(M.year), c: cause, k: s.stats.kills, kids: s.stats.kids });
    M.deaths[cause] = (M.deaths[cause] || 0) + 1;
    const killer = s.deathBy && s.deathBy.id ? s.deathBy : null;
    if (cause === "murder" && killer) {
      killer.stats.kills++;
      // добыча убийцы
      for (const [k, n] of Object.entries(s.inv)) killer.give(k, n);
      killer.remember(`Я убил ${s.name}.`);
      killer.rAcc += 1.5 * killer.ge.agr - 1.5 * killer.ge.emp;
      if (!first("murder", `${killer.name} убил ${s.name}. Первое убийство.`)) {
        if ([3, 5, 10, 20].includes(killer.stats.kills)) chronicle(`${killer.name} убил уже ${killer.stats.kills} человек.`, true);
      }
    } else if (cause === "age") first("oldage", `${s.name} первым умер от старости, в ${Math.floor(s.age)} лет.`);
    if (s.wife || (M.god && M.god.spouse === s.id)) {
      const why = { famine: "от голода", age: "от старости", murder: s.deathBy?.name ? `от руки ${s.deathBy.name}` : "от чужой руки", fire: "в огне", fall: "разбившись при падении", drown: "утонув", wolf: "от зубов волка", shade: "от тени", disease: "от болезни", birth: "в родах" }[cause] || `(${cause})`;
      chronicle(`§c${s.name}, жена Вождя, умерла ${why} в ${Math.floor(s.age)} лет.`, true);
    }
    if (s.spouse != null) { const sp = byId.get(s.spouse) || M.souls.get(s.spouse); if (sp && sp.spouse === s.id) { sp.spouse = null; sp.widow = s.name; } }
    // горе близких
    for (const o of souls) if (o !== s && o.hp > 0 && o.kin.includes(s.id)) {
      o.rAcc -= 2.5 * o.ge.att;
      o.remember(cause === "murder" && killer ? `${killer.name} убил ${s.name}. Почему?..` : `${s.name} умер${cause === "age" ? " от старости" : ""}.`);
      o.th = `${s.name}... больше нет.`;
    }
    if (s.stats.kills >= 3 || s.stats.cmds >= 3 || s.stats.kids >= 6 || s.age > 70)
      chronicle(`Умер ${s.name} (${Math.floor(s.age)} лет): детей ${s.stats.kids}, убийств ${s.stats.kills}, чудес ${s.stats.cmds}.`);
    s.dead = true;
  }
  return dead;
}

// ---------------------------------------------------------------------
//  Мысли — окно во внутреннее состояние
// ---------------------------------------------------------------------
function think(s, r, night) {
  if ((s.thHold || 0) > Z.step) return; // реплика разговора ещё над головой
  if (Math.random() > 0.15) return;
  const opts = [];
  if (s.pain > 1.5) opts.push([s.pain, s.lastAttacker ? `Больно! За что?..` : "Больно..."]);
  if (s.hunger > 0.6) opts.push([s.hunger * 3, pick([s.sex() === 1 ? "Я голодна." : "Я голоден.", "Где найти еду?", "Живот сводит от голода."])]);
  if (night && !lit(s.x, s.y, s.z) && s.ge.fear > 0.5) opts.push([s.ge.fear * 2, pick(["Темно... страшно.", "Что-то движется во тьме.", "Хочу, чтобы скорее рассвело."])]);
  if (s.fatigue > 0.7) opts.push([s.fatigue * 2, s.sex() === 1 ? "Как же я устала." : "Как же я устал."]);
  if (s.lastHit && s.ge.agr > 0.6 && s.ge.emp < 0.3) opts.push([1.5, pick(["Мне понравилось бить.", "Слабые должны бояться меня.", "Чувствую силу."])]);
  const godNear = Z.gods.some((g) => Math.abs(g.x - s.x) + Math.abs(g.z - s.z) <= 8);
  if (s.ge.soc > 0.6 && r < 0 && !(godNear && (s.wife || s.royal))) opts.push([1, "Мне одиноко."]);
  if (s.wife && godNear && Math.random() < 0.5) opts.push([1.2, pick(["Ты рядом — и хорошо.", "Люблю, когда ты дома.", "Посмотри на меня, милый."])]);
  if (s.ge.cur > 0.7) opts.push([0.8, pick(["Что там, за краем мира?", "Почему солнце уходит?", "Интересно, из чего сделан камень?", "Почему мы умираем?"])]);
  if (s.mood > 0.05) opts.push([0.7, pick(["Сегодня хороший день.", "Жить — хорошо.", s.sex() === 1 ? "Я счастлива." : "Я счастлив."])]);
  if (s.mood < -0.1) opts.push([0.7, pick(["Зачем всё это?..", "Плохо мне.", "Мир жесток."])]);
  if (s.heardAge <= 1 && s.heard >= 0) opts.push([0.6, `Кто-то сказал «${M.syl[s.heard]}»...`]);
  if (!opts.length) return;
  opts.sort((a, b) => b[0] - a[0]);
  s.th = opts[Math.random() < 0.7 ? 0 : Math.floor(Math.random() * opts.length)][1];
}

// ---------------------------------------------------------------------
//  Описание личности (для Наблюдателя — сами души этих слов не знают)
// ---------------------------------------------------------------------
export function describe(s) {
  const g = s.ge, t = [];
  if (g.emp < 0.15 && g.agr > 0.7) t.push("психопат");
  else if (g.agr > 0.8) t.push("вспыльчивый");
  if (g.emp > 0.85) t.push("сострадательный");
  if (g.cur > 0.85) t.push("любознательный");
  if (g.fear > 0.85) t.push("боязливый");
  if (g.soc < 0.1) t.push("одиночка");
  else if (g.soc > 0.9) t.push("общительный");
  if (g.lr > 0.022) t.push("быстро учится");
  else if (g.lr < 0.005) t.push("медленно учится");
  if (g.temp > 1.35) t.push("непредсказуемый");
  return t.join(", ") || "обычный человек";
}
export function habits(s) {
  const arr = [...s.act].map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]);
  const total = arr.reduce((a, b) => a + b[0], 0) || 1;
  return arr.slice(0, 4).map(([v, i]) => `${ACT[i]} ${Math.round(v / total * 100)}%`).join(", ");
}
export function role(s) {
  if (s.age < 1) return "Младенец";
  if (s.stats.kills >= 3) return "Убийца";
  if (s.stats.cmds >= 3) return "Чародей";
  if (s.isChild()) return "Ребёнок";
  const a = s.act, tot = a.reduce((x, y) => x + y, 0) || 1, f = (i) => a[i] / tot;
  const best = [...a].map((v, i) => [v, i]).sort((x, y) => y[0] - x[0])[0][1];
  if (s.home && f(SK.BUILD) > 0.08) return "Строитель";
  return ["Собиратель", "Едок", "Охотник", "Лесоруб", "Каменотёс", "Мастер", "Строитель", "Соня", "Воин", "Беглец", "Верный Вождю", "Семьянин", "Земледелец", "Светоносец", "Странник"][best];
}


// =====================================================================
//  Исполнение умений (врождённые навыки тела)
// =====================================================================
const ADJ = [[0, -1], [1, 0], [0, 1], [-1, 0]];
// Поиск пути по миру людей: шаг на соседнюю клетку, подъём на 1, спуск до 3
function findPath(s, goal, R = 22, budget = 2500) {
  const key = (x, y, z) => (y * 4096 + (z + 1024)) * 4096 + (x + 1024);
  const start = [s.x, s.y, s.z];
  if (goal(s.x, s.y, s.z)) return [];
  const prev = new Map([[key(...start), null]]), q = [start];
  let n = 0, qi = 0;
  while (qi < q.length && n++ < budget) {
    const [x, y, z] = q[qi++];
    for (const [dx, dz] of ADJ) {
      const nx = x + dx, nz = z + dz;
      if (Math.abs(nx - s.x) > R || Math.abs(nz - s.z) > R) continue;
      for (const dy of [0, 1, -1, -2, -3]) {
        const ny = y + dy;
        if (!inside(nx, ny, nz)) continue;
        const f = get(nx, ny, nz), h = get(nx, ny + 1, nz), below = get(nx, ny - 1, nz);
        if (solid(f) || solid(h) || f === T.FIRE || f === T.LAVA) continue;
        if (!solid(below) && f !== T.WATER) continue; // по воде не ходят — только плывут в ней
        if (below === T.FENCE) continue; // на забор не запрыгнуть
        if (dy === 1 && solid(get(x, y + 2, z))) continue;
        const k = key(nx, ny, nz);
        if (prev.has(k)) break;
        prev.set(k, [x, y, z]);
        if (goal(nx, ny, nz)) {
          const path = [[nx, ny, nz]];
          let c = [x, y, z];
          while (c && !(c[0] === s.x && c[1] === s.y && c[2] === s.z)) { path.unshift(c); c = prev.get(key(...c)); }
          return path;
        }
        q.push([nx, ny, nz]);
        break;
      }
    }
  }
  return null;
}
function stepAlong(s, task) {
  if (!task.path || !task.path.length) return false;
  const [nx, ny, nz] = task.path[0];
  const dx = nx - s.x, dz = nz - s.z;
  if (Math.abs(dx) + Math.abs(dz) !== 1) { task.path = null; return false; }
  s.dir = dx > 0 ? 1 : dx < 0 ? 3 : dz > 0 ? 2 : 0;
  const ox = s.x, oz = s.z;
  move(s);
  if (s.x === ox && s.z === oz) { task.path = null; task.blocked = (task.blocked || 0) + 1; return false; }
  task.path.shift();
  return true;
}
const face = (s, x, z) => { const dx = x - s.x, dz = z - s.z; s.dir = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 1 : 3) : (dz > 0 ? 2 : 0); };
const adjTo = (x, z, r = 1) => (ax, ay, az) => Math.abs(ax - x) + Math.abs(az - z) <= r && !(ax === x && az === z);
const md = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
function goTo(s, task, goal, R, budget) {
  if (!task.path || task.t % 25 === 0) task.path = findPath(s, goal, R, budget);
  if (!task.path) { task.done = true; task.fail = true; return false; }
  if (!task.path.length) return true;
  stepAlong(s, task);
  if ((task.blocked || 0) > 6) { task.done = true; task.fail = true; }
  return false;
}
export function threatNear(s, souls, r) {
  const list = [...Z.shades, ...Z.mobs, ...Z.beasts.filter((b) => KINDS[b.kind || 0].predator)];
  if (s.agr() > 0.55 && (s.ge.emp ?? 0.5) < 0.6 && s.rel) for (const o of souls) if (o !== s && !o.isInfant() && !o.isChild() && !o.wife && s.rel[o.id] && s.rel[o.id].r >= 80) list.push(o);
  let best = null, bd = r + 1;
  for (const c of list) { const d = md(s, c) + Math.abs(c.y - s.y); if (d < bd) { bd = d; best = c; } }
  return best;
}
function nearestCell(s, test, R = 20) {
  let best = null, bd = 1e9;
  for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
    const d = Math.abs(dx) + Math.abs(dz);
    if (d >= bd) continue;
    for (let dy = -3; dy <= 3; dy++) {
      const x = s.x + dx, y = s.y + dy, z = s.z + dz;
      if (test(get(x, y, z), x, y, z)) { bd = d; best = [x, y, z]; break; }
    }
  }
  return best;
}
const exposedCell = (x, y, z) => ADJ.some(([dx, dz]) => !solid(get(x + dx, y, z + dz)) || !solid(get(x + dx, y - 1, z + dz)));

// ---------------------------------------------------------------------
//  Строительство без чертежей. Готовых зданий в мире людей нет: у каждой души
//  есть «замысел» — набор чисел (ширина, глубина, высота, порядок материалов,
//  сторона входа, вид крыши, число окон). Замысел случаен, передаётся детям и
//  мутирует; хорош он или плох, показывает только опыт: насколько в доме укрыто,
//  просторно, ровно, прочно и сколько блоков он съел.
//  Базовое знание (законы мира, а не чертёж): блок не висит в воздухе, стены растут
//  из земли, крыша лежит на стенах, человеку нужен вход и два блока высоты над головой,
//  строить надо на ровном свободном месте, а не среди деревьев и чужих построек,
//  обработанные материалы (доски, камень) прочнее сырых (бревно, земля, песок).
// ---------------------------------------------------------------------
const RAND = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const MAT_KNOWLEDGE = ["planks", "stone", "wood", "dirt", "sand"]; // от прочного к сырому; опыт тасует
const MAT_QUALITY = { [T.PLANKS]: 1, [T.COBBLE]: 1, [T.GLASS]: 1, [T.DOOR]: 1, [T.LOG]: 0.5, [T.GROUND]: 0.4, [T.SAND]: 0.25 };
const BUILD_ITEMS = ["planks", "stone", "dirt", "wood", "sand"];
const GOOD_ITEMS = ["planks", "stone", "wood"]; // настоящие стройматериалы; земля и песок — только когда больше ничего нет
const DOOR_DIR = [0, 2, 1, 3]; // сторона входа (0 восток, 1 запад, 2 юг, 3 север) -> направление двери в Bedrock (0 В, 1 Ю, 2 З, 3 С)
const ITEM_CELL = { planks: T.PLANKS, stone: T.COBBLE, dirt: T.GROUND, wood: T.LOG, sand: T.SAND };
const ROOF_STEPS = 2;
export const isDesign = (d) => !!d && !Array.isArray(d) && typeof d.w === "number";
export const cloneDesign = (d) => (isDesign(d) ? { ...d, mat: d.mat.slice() } : null);
export function randomDesign() {
  const mat = MAT_KNOWLEDGE.slice();
  for (let i = 0; i < 3; i++) if (Math.random() < 0.5) { const a = RAND(0, 4), b = RAND(0, 4); [mat[a], mat[b]] = [mat[b], mat[a]]; }
  return { w: RAND(3, 5), d: RAND(3, 5), h: RAND(2, 4), mat, door: RAND(0, 3), roof: [0, 1, 1, 2][RAND(0, 3)], win: RAND(0, 2) };
}
export function mutateDesign(src) {
  if (!isDesign(src)) return randomDesign();
  const d = cloneDesign(src);
  for (let n = RAND(1, 2); n > 0; n--) {
    switch (RAND(0, 7)) {
      case 0: d.w = Math.max(3, Math.min(6, d.w + (Math.random() < 0.5 ? -1 : 1))); break;
      case 1: d.d = Math.max(3, Math.min(6, d.d + (Math.random() < 0.5 ? -1 : 1))); break;
      case 2: d.h = Math.max(2, Math.min(4, d.h + (Math.random() < 0.5 ? -1 : 1))); break;
      case 3: { const a = RAND(0, 4), b = RAND(0, 4); [d.mat[a], d.mat[b]] = [d.mat[b], d.mat[a]]; break; }
      case 4: d.door = RAND(0, 3); break;
      case 5: d.roof = Math.random() < 0.85 ? (d.roof ? 3 - d.roof : 1) : 0; break; // плоская <-> ступенчатая, редко без крыши
      case 6: d.win = Math.max(0, Math.min(3, d.win + (Math.random() < 0.5 ? -1 : 1))); break;
      default: { const b = Math.random() < 0.5; d.w = Math.max(3, Math.min(6, d.w + (b ? 1 : -1))); d.d = Math.max(3, Math.min(6, d.d + (b ? 1 : -1))); }
    }
  }
  return d;
}
// насколько здесь укрыто: крыша над головой и стены вокруг (0..1). Стену «чувствуешь» рукой на расстоянии до 3 блоков.
export function shelterQ(x, y, z) {
  let roof = 0;
  for (let dy = 2; dy <= 4; dy++) if (solid(get(x, y + dy, z))) { roof = 1; break; }
  let walls = 0;
  for (const [dx, dz] of ADJ) for (let k = 1; k <= 3; k++) if (solidFor(get(x + dx * k, y, z + dz * k)) || solidFor(get(x + dx * k, y + 1, z + dz * k))) { walls++; break; }
  return 0.4 * roof + 0.15 * walls;
}
// земля и песок идут в стены, только если хороших материалов нет давно (лес и камень недоступны)
export const dirtOk = (s) => s.lackY != null && M.year - s.lackY > 3;
export function buildMaterials(s) { return (dirtOk(s) ? BUILD_ITEMS : GOOD_ITEMS).reduce((a, k) => a + (s.inv[k] || 0), 0); }
function placeCell(s, x, y, z, t, look) {
  if (!inside(x, y, z) || get(x, y, z) !== T.AIR) return false;
  set(x, y, z, t); s.stats.placed++;
  Z.placed.set(protKey(x, y, z), t); Z.houses.add(protKey(x, y, z));
  if (look) Z.look.set(protKey(x, y, z), look); else Z.look.delete(protKey(x, y, z));
  return true;
}
// Карта растёт и сдвигает начало координат — вызывается из live.finishExpand ровно один раз за расширение:
// адреса домов сдвигаются, недостроенные планы отменяются
export function shiftHomes(dx, dz) {
  for (const h of new Set([...M.souls.values()].map((q) => q.home).filter(Boolean))) { h[0] += dx; h[2] += dz; }
  for (const q of M.souls.values()) {
    if (q.task && q.task.plan) q.task.done = true;
    if (q.site) { q.site.x0 += dx; q.site.z0 += dz; }
    if (q.house) { q.house.x0 += dx; q.house.z0 += dz; }
  }
}
// блок, поставленный душой (а не природой)
const isBuilt = (x, y, z) => { const k = protKey(x, y, z); return Z.houses.has(k) && Z.placed.get(k) === get(x, y, z); };
// базовое знание: блок не висит в воздухе и не лепится к деревьям и чужим постройкам
function blockPlaceOk(x, y, z) {
  const b = get(x, y - 1, z);
  if (!solid(b) || b === T.LEAVES || b === T.LOG && !isBuilt(x, y - 1, z)) return false;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) {
    const t = get(x + dx, y + dy, z + dz);
    if ((t === T.LEAVES || t === T.LOG) && !isBuilt(x + dx, y + dy, z + dz)) return false;
    if (isProt(x + dx, y + dy, z + dz) || isBuilt(x + dx, y + dy, z + dz)) return false;
  }
  return true;
}
// Клетки постройки по замыслу: x0,z0 — угол, cy — уровень пола. role: w стена, r крыша, d вход, n окно
function designCells(d, x0, z0, cy) {
  const { w, d: dd, h } = d, out = [];
  const dir = [[w - 1, Math.floor((dd - 1) / 2)], [0, Math.floor((dd - 1) / 2)], [Math.floor((w - 1) / 2), dd - 1], [Math.floor((w - 1) / 2), 0]];
  const door = dir[d.door & 3];
  const wins = [];
  for (let k = 1; k <= d.win; k++) wins.push(dir[(d.door + k) & 3].join());
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) for (let j = 0; j < dd; j++) {
    if (i > 0 && i < w - 1 && j > 0 && j < dd - 1) continue; // внутри пусто
    const isDoor = i === door[0] && j === door[1];
    if (isDoor && y === 0) out.push({ x: x0 + i, y: cy, z: z0 + j, r: "d", f: DOOR_DIR[d.door & 3] });
    else if (isDoor && y === 1) out.push({ x: x0 + i, y: cy + 1, z: z0 + j, r: "e", f: DOOR_DIR[d.door & 3] }); // проём в два блока: дверь двустворчатая по высоте
    else if (y === 1 && wins.includes(i + "," + j)) out.push({ x: x0 + i, y: cy + 1, z: z0 + j, r: "n" });
    else out.push({ x: x0 + i, y: cy + y, z: z0 + j, r: "w" });
  }
  if (d.roof) for (let layer = 0; layer < (d.roof === 2 ? ROOF_STEPS : 1); layer++) {
    for (let i = layer; i < w - layer; i++) for (let j = layer; j < dd - layer; j++)
      out.push({ x: x0 + i, y: cy + h + layer, z: z0 + j, r: "r", k: Math.min(i, j, w - 1 - i, dd - 1 - j) });
  }
  // снизу вверх, крыша от краёв к середине: каждый блок ложится на уже стоящий
  return out.sort((a, b) => a.y - b.y || (a.k ?? 0) - (b.k ?? 0));
}
const SITE_GROUND = new Set([T.GROUND, T.STONE, T.SAND, T.GRAVEL]);
// ровное свободное место для постройки w x dd x h: вокруг на 2 клетки только воздух (ни деревьев, ни чужих построек, ни Вождя)
function siteOk(x0, z0, w, dd, h, cy) {
  for (let x = x0 - 2; x < x0 + w + 2; x++) for (let z = z0 - 2; z < z0 + dd + 2; z++) {
    if (x < 1 || z < 1 || x >= W - 1 || z >= D - 1) return false;
    const near = x >= x0 - 1 && x < x0 + w + 1 && z >= z0 - 1 && z < z0 + dd + 1;
    const sy = surfaceY(x, z), g = get(x, sy - 1, z);
    if (near ? (sy !== cy || !SITE_GROUND.has(g)) : (Math.abs(sy - cy) > 2 || g === T.WATER || g === T.LAVA)) return false;
    if (near && isProt(x, cy - 1, z)) return false;
    for (let y = cy; y <= cy + h + 2; y++) if (get(x, y, z) !== T.AIR || isProt(x, y, z)) return false;
  }
  return true;
}
function homeAnchor(s) {
  if (s.home) return s.home;
  const sp = s.spouse != null ? M.souls.get(s.spouse) : null;
  if (sp && sp.home) return sp.home;
  let best = null, bd = 1e9;
  for (const id of [...(s.par || []), ...(s.kin || [])]) {
    const o = M.souls.get(id);
    if (o && o.home) { const dd = Math.abs(o.home[0] - s.x) + Math.abs(o.home[2] - s.z); if (dd < bd) { bd = dd; best = o.home; } }
  }
  return best || [s.x, s.y, s.z];
}
// ищем площадку поближе к семье (и к себе)
function findSite(s, d) {
  const [ax, , az] = homeAnchor(s);
  const hx = Math.floor((d.w - 1) / 2), hz = Math.floor((d.d - 1) / 2);
  let best = null, bs = 1e9;
  for (let R = 0; R <= 22; R++) for (let dx = -R; dx <= R; dx++) for (let dz = -R; dz <= R; dz++) {
    if (Math.max(Math.abs(dx), Math.abs(dz)) !== R) continue;
    const x0 = ax + dx - hx, z0 = az + dz - hz;
    const sc = Math.abs(dx) + Math.abs(dz) + 0.3 * (Math.abs(x0 + hx - s.x) + Math.abs(z0 + hz - s.z));
    if (sc >= bs) continue;
    if (x0 < 1 || z0 < 1 || x0 + d.w >= W - 1 || z0 + d.d >= D - 1) continue;
    const cy = surfaceY(x0 + hx, z0 + hz);
    if (Math.abs(cy - s.y) > 6 || !siteOk(x0, z0, d.w, d.d, d.h, cy)) continue;
    best = { x0, z0, cy }; bs = sc;
  }
  return best;
}
// оценка готового дома опытом: укрытие, замкнутость, простор, прочность, аккуратность, материал, цена
function evalHouse(P) {
  const d = P.d, cells = P.cells, [cx, cy, cz] = P.center;
  let placed = 0, supOk = 0, wallTot = 0, wallOk = 0, roofTot = 0, roofOk = 0, matQ = 0, rawMat = {}, wallN = 0;
  for (const c of cells) {
    const t = get(c.x, c.y, c.z), has = solidFor(t);
    if (c.r === "r" && c.k === 0 && c.y === P.cy + d.h) { roofTot++; if (has) roofOk++; }
    if (c.r === "w" && c.y === P.cy) { wallTot++; if (has) wallOk++; }
    if (!has) continue;
    placed++; matQ += MAT_QUALITY[t] ?? 0.3;
    if (c.r === "w") { rawMat[t] = (rawMat[t] || 0) + 1; wallN++; }
    if (solid(get(c.x, c.y - 1, c.z)) || ADJ.some(([dx, dz]) => solid(get(c.x + dx, c.y, c.z + dz)) && get(c.x + dx, c.y, c.z + dz) !== T.LEAVES)) supOk++;
  }
  let roofFull = 0;
  if (d.roof) { let n = 0; for (let i = 0; i < d.w; i++) for (let j = 0; j < d.d; j++) if (solid(get(P.x0 + i, P.cy + d.h, P.z0 + j))) n++; roofFull = n / (d.w * d.d); }
  let free = 0;
  for (let i = 1; i < d.w - 1; i++) for (let j = 1; j < d.d - 1; j++) for (let y = 0; y < d.h; y++) if (!solid(get(P.x0 + i, P.cy + y, P.z0 + j))) free++;
  const doorway = !solid(get(P.door[0], P.cy, P.door[1])) || get(P.door[0], P.cy, P.door[1]) === T.DOOR;
  const headroom = d.h >= 2 && !solid(get(cx, cy, cz)) && !solid(get(cx, cy + 1, cz));
  const uni = wallN ? Math.max(...Object.values(rawMat)) / wallN : 0;
  const neat = 0.5 * (1 - Math.abs(d.w - d.d) / Math.max(d.w, d.d)) + 0.5 * uni;
  const S = shelterQ(cx, cy, cz);
  const q = 0.30 * S + 0.15 * (0.5 * (wallTot ? wallOk / wallTot : 0) + 0.5 * roofFull) + 0.12 * Math.min(1, free / 12) +
    0.08 * (placed ? supOk / placed : 0) + 0.08 * neat + 0.15 * (placed ? matQ / placed : 0) +
    0.05 * (d.win > 0 && d.roof ? 1 : 0) + 0.07 * (doorway ? 1 : 0) - 0.12 * Math.min(1, placed / 80);
  return headroom ? Math.max(0, q) : 0;
}


// ---------------------------------------------------------------------
//  Семья и дом: один дом на семью; достройка начатого; обстановка
// ---------------------------------------------------------------------
export const BUILD_STATS = { started: 0, done: 0, dropped: 0, noPath: 0, adopted: 0, died: 0 }; // для проверки: сколько домов начато, достроено, брошено
const cloneJ = (o) => (o ? JSON.parse(JSON.stringify(o)) : o);
function houseGeom(h) {
  const mw = Math.floor((h.w - 1) / 2), md_ = Math.floor((h.d - 1) / 2);
  const door = [[h.w - 1, md_], [0, md_], [mw, h.d - 1], [mw, 0]][h.door & 3];
  const out = ADJ4[h.door & 3];
  return { c: [h.x0 + mw, h.cy, h.z0 + md_], door: [h.x0 + door[0], h.z0 + door[1]], di: door, out, mw, mdd: md_ };
}
const ADJ4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]; // сторона входа: восток, запад, юг, север
// участок ещё годен: свои блоки на месте, чужого и лишнего нет
function siteValid(site) {
  if (!site || !isDesign(site.d) || (site.y != null && M.year - site.y > 3)) return false;
  const cells = designCells(site.d, site.x0, site.z0, site.cy);
  let bad = 0;
  for (const c of cells) {
    const t = get(c.x, c.y, c.z);
    if (t === T.AIR) continue;
    const k = protKey(c.x, c.y, c.z);
    if (!(Z.houses.has(k) && Z.placed.get(k) === t)) bad++;
  }
  for (const [x, z] of [[site.x0, site.z0], [site.x0 + site.d.w - 1, site.z0 + site.d.d - 1]]) if (!solid(get(x, site.cy - 1, z)) || get(x, site.cy - 1, z) === T.LEAVES) bad += 3;
  return bad <= 2;
}
const spouseOf = (s) => (s.spouse != null ? M.souls.get(s.spouse) : null);
// Один дом на семью: супруги делят дом, дети живут у родителей, пока не женятся
function adoptHome(s) {
  if (s.isChild()) return;
  const sp = spouseOf(s);
  if (sp) {
    if (s.withParents) { s.withParents = false; s.home = null; s.homeQ = 0; s.house = null; } // женился — съезжает от родителей
    if (sp.home && !sp.withParents && (!s.home || (s.sex() === 1 && s.home !== sp.home))) {
      s.home = sp.home; s.homeQ = sp.homeQ ?? 0; s.house = cloneJ(sp.house); if (s.site) BUILD_STATS.adopted++; s.site = null;
    }
    return;
  }
  if (s.home && !s.withParents) return;
  if (s.home && s.withParents) { // родительский дом исчез или сменился
    const pa = [...(s.par || [])].map((id) => M.souls.get(id)).find((o) => o && o.home);
    if (pa && pa.home !== s.home) { s.home = pa.home; s.homeQ = pa.homeQ ?? 0; s.house = cloneJ(pa.house); }
    return;
  }
  const pa = [...(s.par || [])].map((id) => M.souls.get(id)).filter((o) => o && o.home).sort((a, b) => (b.homeQ ?? 0) - (a.homeQ ?? 0))[0];
  if (pa) { s.home = pa.home; s.homeQ = pa.homeQ ?? 0; s.house = cloneJ(pa.house); s.withParents = true; s.site = null; }
}
const unplace = (x, y, z) => { set(x, y, z, T.AIR); const k = protKey(x, y, z); Z.placed.delete(k); Z.houses.delete(k); Z.look.delete(k); };
// есть проход от порога до середины дома
function walkable(h) {
  const g = houseGeom(h), y = h.cy;
  const pass = (x, z) => !solid(get(x, y, z)) && !solid(get(x, y + 1, z)) && get(x, y, z) !== T.WATER;
  const sx = g.door[0] + g.out[0], sz = g.door[1] + g.out[1];
  const seen = new Set([sx + "," + sz]), q = [[sx, sz]];
  for (let n = 0; n < q.length; n++) {
    const [x, z] = q[n];
    if (x === g.c[0] && z === g.c[2]) return true;
    for (const [dx, dz] of ADJ) { const k = (x + dx) + "," + (z + dz); if (!seen.has(k) && Math.abs(x + dx - g.c[0]) <= 8 && Math.abs(z + dz - g.c[2]) <= 8 && pass(x + dx, z + dz)) { seen.add(k); q.push([x + dx, z + dz]); } }
  }
  return !pass(sx, sz) ? true : false;
}
// обставить дом: дверь в проём, кровать, факел на ночь. Мебель не загораживает путь от двери к середине.
function furnishHome(s) {
  const h = s.house;
  if (!h || !s.home || !(s.inv.door > 0 || s.inv.bed > 0 || (s.inv.torch > 0 && isNight()))) return;
  const g = houseGeom(h), y = h.cy;
  if (s.home[0] !== g.c[0] || s.home[2] !== g.c[2] || s.home[1] !== y) return;
  const [dx0, dz0] = g.door;
  if (s.inv.door > 0 && get(dx0, y, dz0) === T.AIR && get(dx0, y + 1, dz0) === T.AIR) {
    const f = DOOR_DIR[h.door & 3];
    if (placeCell(s, dx0, y, dz0, T.DOOR, { k: "door", half: 0, f })) { placeCell(s, dx0, y + 1, dz0, T.DOOR, { k: "door", half: 1, f }); s.take("door"); first("door", `${s.name} поставил дверь.`); }
  }
  const onLine = (i, j) => (h.door & 3) < 2 ? j === g.di[1] : i === g.di[0];
  const free = (i, j) => {
    if (i < 1 || j < 1 || i > h.w - 2 || j > h.d - 2) return false;
    const x = h.x0 + i, z = h.z0 + j;
    return !(x === g.c[0] && z === g.c[2]) && !onLine(i, j) && get(x, y, z) === T.AIR && get(x, y + 1, z) === T.AIR && solid(get(x, y - 1, z)) && !isProt(x, y, z);
  };
  let hasBed = false;
  for (let i = 1; i < h.w - 1; i++) for (let j = 1; j < h.d - 1; j++) if (get(h.x0 + i, y, h.z0 + j) === T.BED) hasBed = true;
  if (s.inv.bed > 0 && !hasBed) {
    let best = null, bs = -1;
    const V = [[0, 1], [-1, 0], [0, -1], [1, 0]]; // направление кровати в Bedrock: 0 юг, 1 запад, 2 север, 3 восток (от ног к голове)
    for (let i = 1; i < h.w - 1; i++) for (let j = 1; j < h.d - 1; j++) for (let f = 0; f < 4; f++) {
      const i2 = i + V[f][0], j2 = j + V[f][1];
      if (!free(i, j) || !free(i2, j2)) continue;
      const wall = (i2 + V[f][0] < 1 || i2 + V[f][0] > h.w - 2 || j2 + V[f][1] < 1 || j2 + V[f][1] > h.d - 2) ? 1 : 0; // изголовьем к стене
      if (wall > bs) { bs = wall; best = [i, j, i2, j2, f]; }
    }
    if (best) {
      const [i, j, i2, j2, f] = best, a = [h.x0 + i, h.z0 + j], b = [h.x0 + i2, h.z0 + j2];
      placeCell(s, a[0], y, a[1], T.BED, { k: "bed", head: false, f }); placeCell(s, b[0], y, b[1], T.BED, { k: "bed", head: true, f });
      if (walkable(h)) { s.take("bed"); first("bed_place", `${s.name} поставил кровать в доме.`); }
      else { unplace(a[0], y, a[1]); unplace(b[0], y, b[1]); }
    } else {
      outer: for (let i = 1; i < h.w - 1; i++) for (let j = 1; j < h.d - 1; j++) if (free(i, j)) { // места на двухместную нет — хотя бы охапка сена
        placeCell(s, h.x0 + i, y, h.z0 + j, T.BED);
        if (walkable(h)) { s.take("bed"); first("bed_place", `${s.name} устроил лежанку в доме.`); } else unplace(h.x0 + i, y, h.z0 + j);
        break outer;
      }
    }
  }
  if (s.inv.torch > 0 && isNight() && !nearType(g.c[0], y, g.c[2], T.TORCH, 4)) {
    let spot = null;
    for (let i = 1; i < h.w - 1 && !spot; i++) for (let j = 1; j < h.d - 1; j++) if (free(i, j)) { spot = [h.x0 + i, h.z0 + j]; break; }
    if (!spot) { const px = -g.out[1], pz = g.out[0], x = dx0 + g.out[0] + px, z = dz0 + g.out[1] + pz; if (get(x, y, z) === T.AIR && solid(get(x, y - 1, z))) spot = [x, z]; } // дом тесный — факел снаружи у входа
    if (spot) { set(spot[0], y, spot[1], T.TORCH); s.take("torch"); first("torch", `${s.name} поставил факел — свет во тьме.`); }
  }
}

// изготовить именно этот рецепт
function craftRecipe(s, r) {
  const ins = { ...r.in };
  if (r.fireFree && (nearType(s.x, s.y, s.z, T.TORCH, 2) || nearType(s.x, s.y, s.z, T.FURNACE, 2))) delete ins[r.fireFree];
  if (!Object.entries(ins).every(([k, n]) => (s.inv[k] || 0) >= n)) return false;
  for (const [k, n] of Object.entries(ins)) s.take(k, n);
  for (const [k, n] of Object.entries(r.out)) s.give(k, n);
  s.stats.crafts++;
  if (!s.known["r:" + r.id]) { s.known["r:" + r.id] = 1; s.rAcc += 1.2 * s.ge.cur; s.remember(`Я научился делать ${RECIPE_RU[r.id]}!`); }
  first("craft:" + r.id, `${s.name} изобрёл ${RECIPE_RU[r.id]}.`);
  return true;
}
export function canCraftAny(s) { return RECIPES.some((r) => recipeOk(s, r)); }
function recipeOk(s, r) {
  if (r.furnace && !nearType(s.x, s.y, s.z, T.FURNACE, 2)) return false;
  if (r.fire && !(nearType(s.x, s.y, s.z, T.TORCH, 2) || nearType(s.x, s.y, s.z, T.FURNACE, 2))) return false;
  // не делать лишнего: одна кирка, один меч каждого вида, броня — один раз
  for (const k of Object.keys(r.out)) if (/sword|tool|armor|furnace|bed/.test(k) && s.inv[k]) return false;
  if (r.out.sticks && ((s.inv.sticks || 0) >= 4 || (s.inv.planks || 0) < 6)) return false;
  if (r.out.planks && (s.inv.planks || 0) >= 32) return false;
  if (r.out.torch && (s.inv.torch || 0) >= 8) return false;
  if (r.out.door && (s.inv.door || 0) >= 1) return false;
  if (r.out.book && (s.inv.book || 0) >= 1) return false;
  if (r.out.bread && (s.inv.bread || 0) >= 6) return false;
  return Object.entries(r.in).every(([k, n]) => (s.inv[k] || 0) >= n);
}

// ---------------------------------------------------------------------
//  Действия жены по просьбе (main.js wifeAct): лечь на кровать, сесть, обнять, поцеловать, смотреть на Вождя
//  task.act = { type: "bed"|"sit"|"look"|"come"|"kiss"|"hug", ... }; координаты кровати — настоящие мировые
// ---------------------------------------------------------------------
const nearestGod = (s) => Z.gods.slice().sort((a, b) => md(s, a) - md(s, b))[0];
function actTask(s, task, souls) {
  const a = task.act, god = nearestGod(s);
  const toward = (tx, tz, r = 1, R = 30) => {
    if (!task.path || task.t % 4 === 0) task.path = findPath(s, adjTo(tx, tz, r), R, 2500);
    if (!task.path) return null; // не добраться
    if (!task.path.length) return true;
    stepAlong(s, task);
    return (task.blocked || 0) > 8 ? null : false;
  };
  switch (a.type) {
    case "sit": s.pose = 1; s.poseAt = null; task.t = 1; return;
    case "look": s.lookAt = !!god; if (god) face(s, god.x, god.z); task.t = 1; return;
    case "come": {
      if (!god || task.t > 150) { task.done = true; return; }
      if (md(s, god) <= 1 || (md(s, god) <= 2 && task.t > 100)) { face(s, god.x, god.z); task.act = null; task.stay = true; s.hold = 200; s.order = { k: SK.SLEEP, stay: true }; return; }
      if (toward(god.x, god.z) === null) { task.done = true; task.fail = true; }
      return;
    }
    case "kiss": case "hug": {
      if (!god || task.t > 200) { task.done = true; return; }
      if (md(s, god) <= 1 && Math.abs(god.y - s.y) <= 1) {
        face(s, god.x, god.z); s.lookAt = true;
        if (a.at == null) { a.at = task.t; s.anim = a.type === "kiss" ? 1 : 2; if (hooks.onAct) hooks.onAct(s, a.type); }
        if (task.t - a.at > 7) s.anim = 0; // наклон/объятие — несколько секунд
        if (task.t - a.at > 24) { task.done = true; if (!s.order || s.order.until) s.order = { k: SK.FOLLOW, until: Z.step + 400 }; } // после ласки — побыть рядом с ним
        return;
      }
      if (a.at != null) { s.anim = 0; if (task.t - a.at > 24) task.done = true; }
      if (toward(god.x, god.z) === null) { task.done = true; task.fail = true; }
      return;
    }
    case "bed": {
      if (a.wx != null && s.pose !== 2) {
        const bx = Math.floor(a.wx) - Z.origin.x, bz = Math.floor(a.wz) - Z.origin.z;
        if (!a.near && md(s, { x: bx, z: bz }) > 1) {
          const r = toward(bx, bz);
          if (r === null || task.t > 300) a.wx = null; // не добраться — ляжет, где стоит
          if (!r) return;
        }
        a.near = true;
        s.pose = 2; s.poseAt = { x: a.px != null ? a.px : Math.floor(a.wx) + 0.5, y: a.wy, z: a.pz != null ? a.pz : Math.floor(a.wz) + 0.5, yaw: a.yaw, hx: a.hx, hz: a.hz };
        face(s, bx, bz);
        a.night = isNight();
      } else if (a.wx == null && s.pose !== 2) { s.pose = 2; s.poseAt = null; a.night = isNight(); }
      task.t = 1;
      s.fatigue = Math.max(0, s.fatigue - 1 / 60);
      if (s.hunger < 0.7) s.hp = Math.min(20, s.hp + 0.05);
      if (a.night && !isNight() && s.fatigue < 0.05) { s.order = null; task.done = true; } // утром встаёт сама
      return;
    }
  }
  task.done = true;
}

function runSkill(s, task, souls, byId) {
  const [fx, fy, fz] = front(s);
  switch (task.k) {
    case SK.FORAGE: {
      if (!task.goal) {
        const search = (R) => {
          let best = null, bd = R;
          for (const [i, v] of Z.bushes) if (v === 0) { const [x, y, z] = XYZ(i); const d = Math.abs(x - s.x) + Math.abs(z - s.z); if (d < bd && !isBad(s, i)) { bd = d; best = [x, y, z, "bush"]; } }
          for (const [i, st] of Z.crops) if (st >= 7) { const [x, y, z] = XYZ(i); const d = Math.abs(x - s.x) + Math.abs(z - s.z); if (d < bd && !isBad(s, i)) { bd = d; best = [x, y, z, "crop"]; } }
          return best;
        };
        let best = search(24);
        if (!best) best = search(48); // поблизости пусто — ищет дальше
        if (!best && s.hunger > 0.5) best = search(160); // голод гонит и далеко
        if (!best && s.foodAt && Math.abs(s.foodAt[0] - s.x) + Math.abs(s.foodAt[1] - s.z) > 14) {
          // помнит, где в последний раз нашла еду, — идёт туда
          const dx = s.foodAt[0] - s.x, dz = s.foodAt[1] - s.z, d = Math.hypot(dx, dz), k = Math.min(1, 20 / d);
          task.k = SK.EXPLORE; task.t = 0; task.goal = [Math.round(s.x + dx * k + (Math.random() - 0.5) * 4), Math.round(s.z + dz * k + (Math.random() - 0.5) * 4)];
          return;
        }
        if (!best) {
          // ягод нет — шарит в траве: там попадаются семена (как у игрока)
          if (get(s.x, s.y - 1, s.z) === T.GROUND && Math.random() < 0.25) { s.give("seeds"); first("seeds", `${s.name} нашёл в траве семена.`); }
          task.k = Z.prey.some((x) => md(s, x) <= 20) && !s.isChild() ? SK.HUNT : (s.inv.seeds && !s.isChild() && s.hunger < 0.5 ? SK.FARM : SK.EXPLORE); task.t = 0; return;
        }
        task.goal = best;
      }
      const [gx, gy, gz, kind] = task.goal, gi = I(gx, gy, gz);
      if (kind === "bush") {
        if (Z.bushes.get(gi) !== 0) { task.done = true; if (s.hunger > 0.35) eat(s); return; }
        const dd = Math.abs(gx - s.x) + Math.abs(gz - s.z), R = Math.max(26, dd + 10), bud = Math.min(30000, Math.max(2500, 4 * dd * dd));
        if (goTo(s, task, (x, y, z) => x === gx && z === gz && Math.abs(y - gy) <= 1, R, bud)) { pickBush(s, gi); task.done = true; }
      } else {
        if (get(gx, gy, gz) !== T.CROP || !(Z.crops.get(gi) >= 7)) { task.done = true; return; }
        const dd = Math.abs(gx - s.x) + Math.abs(gz - s.z), R = Math.max(26, dd + 10), bud = Math.min(30000, Math.max(2500, 4 * dd * dd));
        if (goTo(s, task, (x, y, z) => adjTo(gx, gz)(x, y, z) && Math.abs(y - gy) <= 1, R, bud)) { face(s, gx, gz); harvestAt(s, gx, gy, gz); task.done = true; }
      }
      if (task.done && task.fail) markBad(s, gi);
      if (task.done && s.hunger > 0.35) eat(s);
      return;
    }
    case SK.EAT: eat(s); task.done = true; return;
    case SK.HUNT: {
      const prey = Z.prey.slice().sort((a, b) => md(s, a) - md(s, b))[0];
      if (!prey || md(s, prey) > 20 || task.t > 200) { task.done = true; return; }
      if (md(s, prey) <= 1 && Math.abs(prey.y - s.y) <= 1) { face(s, prey.x, prey.z); attack(s, ...front(s), souls); if (s.inv.meat && s.hunger > 0.4) eat(s); return; }
      if (task.t % 4 === 0) task.path = findPath(s, adjTo(prey.x, prey.z), 22, 1500);
      if (!task.path) { task.done = true; return; }
      stepAlong(s, task);
      return;
    }
    case SK.CHOP: case SK.MINE: {
      const want = task.k === SK.CHOP ? (t) => t === T.LOG : (t) => t === T.STONE || t === T.COBBLE || (s.inv.stone_tool && (t === T.COAL || t === T.IRON));
      if (!task.goal || !want(get(...task.goal))) {
        if ((task.got || 0) >= 4) { task.done = true; return; }
        task.goal = nearestCell(s, (t, x, y, z) => want(t) && !isProt(x, y, z) && !isBuilt(x, y, z) && y >= s.y - 1 && y <= s.y + 1 && exposedCell(x, y, z), 18);
        task.path = null;
        if (!task.goal) { task.done = true; task.fail = true; return; }
      }
      const [gx, gy, gz] = task.goal;
      if (goTo(s, task, (x, y, z) => adjTo(gx, gz)(x, y, z) && Math.abs(y - gy) <= 1 && md({ x, z }, { x: gx, z: gz }) === 1, 20)) {
        face(s, gx, gz);
        const before = s.stats.broken;
        breakFront(s, ...front(s));
        if (s.stats.broken > before) task.got = (task.got || 0) + 1;
      }
      return;
    }
    case SK.CRAFT: {
      const r = RECIPES.find((x) => recipeOk(s, x));
      if (!r) { task.done = true; return; }
      craftRecipe(s, r);
      if (r.id === "furnace" && s.inv.furnace) { s.sel = "furnace"; placeFront(s, fx, fy, fz, souls); }
      return;
    }
    case SK.BUILD: {
      // 1. замысел: достраиваем начатое (своё или супруга), иначе свой лучший с вариацией; ровное свободное место для него
      if (!task.plan) {
        let site = s.site && siteValid(s.site) ? s.site : null;
        if (!site && s.site) BUILD_STATS.dropped++;
        if (!site) s.site = null;
        const sp = spouseOf(s);
        if (!site && sp && sp.site && siteValid(sp.site)) site = s.site = cloneJ(sp.site); // семья строит один дом на двоих
        if (!site) {
          if (!s.design || !s.designPending) s.design = s.bestDesign && Math.random() < 0.9 ? mutateDesign(s.bestDesign) : randomDesign();
          if (!isDesign(s.design)) s.design = randomDesign();
          s.designPending = true;
          const found = findSite(s, s.design);
          if (!found) { s.buildFailY = M.year; s.designPending = false; task.done = true; task.fail = true; return; }
          site = s.site = { d: cloneDesign(s.design), x0: found.x0, z0: found.z0, cy: found.cy, y: M.year };
          BUILD_STATS.started++;
        }
        const d = site.d;
        s.design = cloneDesign(d); s.designPending = true;
        const hx = Math.floor((d.w - 1) / 2), hz = Math.floor((d.d - 1) / 2);
        const cells = designCells(d, site.x0, site.z0, site.cy);
        const dc = cells.find((c) => c.r === "d");
        task.plan = { d, cells, x0: site.x0, z0: site.z0, cy: site.cy, center: [site.x0 + hx, site.cy, site.z0 + hz], door: [dc.x, dc.z], skip: new Set() };
      }
      const P = task.plan, [cx, cy, cz] = P.center;
      if (!(s.x === cx && s.z === cz && Math.abs(s.y - cy) <= 1)) {
        // далеко — идём к участку перегонами (поиск пути ограничен), вблизи — прямо к середине дома
        const dist = Math.abs(s.x - cx) + Math.abs(s.z - cz), far = dist > 36;
        const ok = goTo(s, task, far ? (x, y, z) => Math.abs(x - cx) + Math.abs(z - cz) <= dist - 18 : (x, y, z) => x === cx && z === cz && Math.abs(y - cy) <= 1, 40, 7000);
        if (far && ok) task.path = null;
        if (task.fail) { s.buildFailY = M.year; s.designPending = false; BUILD_STATS.noPath++; if (s.site && (s.site.fails = (s.site.fails || 0) + 1) >= 3) s.site = null; }
        if (far || !ok) return;
      }
      // 2. следующий блок снизу вверх; дверь — если она есть (иначе проём, поставят позже), окно — стеклом, если оно есть, иначе стена
      const cell = P.cells.find((c) => !P.skip.has(c) && get(c.x, c.y, c.z) === T.AIR && (c.r === "d" ? s.inv.door > 0 : c.r === "e" ? get(c.x, c.y - 1, c.z) === T.DOOR : true));
      if (!cell) {
        // построено — оценить опытом
        const q = evalHouse(P), sq = shelterQ(cx, cy, cz);
        if (!s.home || sq >= (s.homeQ ?? 0) || get(s.home[0], s.home[1], s.home[2]) !== T.AIR) {
          const house = { x0: P.x0, z0: P.z0, cy: P.cy, w: P.d.w, d: P.d.d, h: P.d.h, door: P.d.door & 3 };
          s.home = [cx, cy, cz]; s.homeQ = sq; s.house = house; s.withParents = false;
          const sp = spouseOf(s);
          if (sp && (!sp.home || (sp.homeQ ?? 0) < sq)) { sp.home = s.home; sp.homeQ = sq; sp.house = cloneJ(house); sp.withParents = false; sp.site = null; }
        }
        { const sp = spouseOf(s); if (sp && sp.site && sp.site.x0 === P.x0 && sp.site.z0 === P.z0) sp.site = null; } // дом на двоих достроен
        s.site = null; s.lackY = null; BUILD_STATS.done++;
        s.designPending = false; s.lastHouseQ = q;
        if (q > (s.bestQ ?? -1)) { s.bestQ = q; s.bestDesign = cloneDesign(P.d); s.rAcc += 1 + 2 * q * (0.3 + s.ge.fear); s.remember(q >= 0.75 ? "Я построил настоящее укрытие." : "Мой дом стал чуть лучше."); }
        else s.rAcc -= 0.3;
        if (q >= 0.75) first("house", `${s.name} построил дом со стенами, входом и крышей — по своему замыслу.`);
        else if (s.stats.placed > 5) first("hut", `${s.name} впервые сложил что-то вроде жилища.`);
        furnishHome(s);
        task.done = true; return;
      }
      if (cell.r === "d") { if (placeCell(s, cell.x, cell.y, cell.z, T.DOOR, { k: "door", half: 0, f: cell.f })) s.take("door"); else P.skip.add(cell); return; }
      if (cell.r === "e") { if (!placeCell(s, cell.x, cell.y, cell.z, T.DOOR, { k: "door", half: 1, f: cell.f })) P.skip.add(cell); return; }
      if (cell.r === "n" && s.inv.glass > 0) { if (placeCell(s, cell.x, cell.y, cell.z, T.GLASS)) s.take("glass"); else P.skip.add(cell); return; }
      const okItem = (k) => GOOD_ITEMS.includes(k) || dirtOk(s);
      const item = P.d.mat.find((k) => s.inv[k] && okItem(k) && !(cell.r === "r" && k === "sand")) || BUILD_ITEMS.find((k) => s.inv[k] && okItem(k) && !(cell.r === "r" && k === "sand"));
      if (!item) {
        if (dirtOk(s)) {
          // совсем нечем — копать землю неподалёку от дома
          for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0], [1, 1], [-1, -1], [1, -1], [-1, 1]]) for (const k of [3, 4]) {
            const gx = cx + dx * (Math.max(P.d.w, P.d.d) + k - 1), gz = cz + dz * (Math.max(P.d.w, P.d.d) + k - 1), gy = cy - 1;
            if (get(gx, gy, gz) === T.GROUND && get(gx, gy + 1, gz) === T.AIR && !isProt(gx, gy, gz) && get(gx, gy - 1, gz) !== T.AIR) { set(gx, gy, gz, T.AIR); s.give("dirt"); s.fatigue = Math.min(1, s.fatigue + 0.004); return; }
          }
        }
        // материалы кончились: стройка стоит (s.site хранит план), идём за деревом и камнем и вернёмся достраивать
        task.done = true;
        if (P.cells.some((c) => solidFor(get(c.x, c.y, c.z)))) { const q = evalHouse(P); if (q > (s.bestQ ?? -1)) { s.bestQ = q; s.bestDesign = cloneDesign(P.d); } }
        return;
      }
      if (placeCell(s, cell.x, cell.y, cell.z, ITEM_CELL[item])) { s.take(item); if (GOOD_ITEMS.includes(item)) s.lackY = null; }
      else P.skip.add(cell);
      return;
    }
    case SK.SLEEP: {
      if (task.act) { actTask(s, task, souls); return; }
      if (task.stay) { s.fatigue = Math.max(0, s.fatigue - 1 / 120); if (--s.hold <= 0) task.done = true; return; } // «стой здесь»
      if (s.home && !task.fail && !(s.x === s.home[0] && s.z === s.home[2])) {
        const [hx, hy, hz] = s.home;
        if (get(hx, hy, hz) !== T.AIR && get(hx, hy, hz) !== T.BED) s.home = null;
        else if (!goTo(s, task, (x, y, z) => x === hx && z === hz && Math.abs(y - hy) <= 1, 30)) { if (!task.fail) return; task.done = false; } // до дома не дойти — спит где стоит
      }
      if (s.home && s.x === s.home[0] && s.z === s.home[2] && task.t % 10 === 3) furnishHome(s);
      const q = shelterQ(s.x, s.y, s.z), good = q >= 0.7;
      s.fatigue = Math.max(0, s.fatigue - (1 / 90 + q / 60));
      if (s.home && s.x === s.home[0] && s.z === s.home[2]) s.homeQ = q;
      if (s.hunger < 0.7) s.hp = Math.min(20, s.hp + 0.05);
      if (good && isNight()) first("shelter", `${s.name} провёл ночь под крышей.`);
      if (s.fatigue < 0.05 && !isNight()) task.done = true;
      if (task.t > 300) task.done = true;
      return;
    }
    case SK.FIGHT: {
      const tg = threatNear(s, souls, 12);
      if (!tg || s.hp < 5) { task.done = true; return; }
      if (md(s, tg) <= 1 && Math.abs(tg.y - s.y) <= 1) { face(s, tg.x, tg.z); attack(s, ...front(s), souls); return; }
      if (task.t % 3 === 0) task.path = findPath(s, adjTo(tg.x, tg.z), 14, 1200);
      if (!task.path) { task.done = true; return; }
      stepAlong(s, task);
      return;
    }
    case SK.FLEE: {
      const tg = threatNear(s, souls, 12);
      if (!tg || task.t > 40) { task.done = true; return; }
      if (s.home) { const [hx, hy, hz] = s.home; goTo(s, task, (x, y, z) => x === hx && z === hz, 30); return; }
      const opts = ADJ.map(([dx, dz], d) => [d, Math.abs(s.x + dx - tg.x) + Math.abs(s.z + dz - tg.z)]).sort((a, b) => b[1] - a[1]);
      for (const [d] of opts) { s.dir = d; const ox = s.x, oz = s.z; move(s); if (s.x !== ox || s.z !== oz) break; }
      return;
    }
    case SK.FOLLOW: {
      const god = Z.gods.slice().sort((a, b) => md(s, a) - md(s, b))[0];
      if (!god || task.t > 120) { task.done = true; return; }
      if (md(s, god) <= 2) { face(s, god.x, god.z); if (task.t > 30) task.done = true; return; }
      if (task.t % 6 === 0) task.path = findPath(s, adjTo(god.x, god.z, 2), 26, 2000);
      if (!task.path) { task.done = true; return; }
      stepAlong(s, task);
      return;
    }
    case SK.SOCIAL: {
      if (task.meetWith != null) { // меня остановил собеседник: стою, смотрю на него, отвечаю
        const p = byId.get(task.meetWith);
        if (!p || md(s, p) > 2 || task.t > 14) { task.done = true; s.talkWith = null; return; }
        face(s, p.x, p.z); s.talkWith = p.id; s.talkUntil = Z.step + 3;
        if (task.t === 4) sayTo(s, p, "reply");
        return;
      }
      let o = s.spouse != null ? byId.get(s.spouse) : null;
      if (s.isChild() && s.hunger > 0.5) {
        const fed = (q) => Object.keys(FOOD).reduce((a, k) => a + (q.inv[k] || 0), 0);
        o = souls.filter((q) => q !== s && !q.isChild() && (s.par.includes(q.id) || s.kin.includes(q.id)) && fed(q) > 2 && md(s, q) <= 60).sort((a, b) => md(s, a) - md(s, b))[0] || o;
      }
      if (!o || md(s, o) > 30) o = souls.filter((q) => q !== s && !q.isInfant()).sort((a, b) => (s.kin.includes(b.id) - s.kin.includes(a.id)) || md(s, a) - md(s, b))[0];
      if (!o || task.t > 100) { task.done = true; return; }
      if (md(s, o) <= 1 && Math.abs(o.y - s.y) <= 1) {
        face(s, o.x, o.z);
        s.talkWith = o.id; s.talkUntil = Z.step + 3;
        if (task.meet == null) {
          task.meet = task.t; s.metAt = o.metAt = Z.step;
          let kind = null;
          const food = Object.keys(FOOD).find((k) => s.inv[k]);
          if (food && o.hunger > 0.6 && s.hunger < 0.5) { s.sel = food; giveFront(s, ...front(s), souls); kind = "gift"; }
          else if (!s.isChild() && !o.isChild() && o.sex() !== s.sex()) mate(s, ...front(s), souls, byId);
          else useFront(s, ...front(s), souls);
          startMeet(s, o, kind);
        }
        if (task.t - task.meet >= 9) { task.done = true; s.talkWith = null; }
        return;
      }
      if (task.t % 5 === 0) task.path = findPath(s, adjTo(o.x, o.z), 30, 2000);
      if (!task.path) { task.done = true; return; }
      stepAlong(s, task);
      return;
    }
    case SK.FARM: {
      const ripe = nearestCell(s, (t, x, y, z) => t === T.CROP && Z.crops.get(I(x, y, z)) >= 7, 12);
      if (ripe) { if (goTo(s, task, (x, y, z) => adjTo(ripe[0], ripe[2])(x, y, z) && Math.abs(y - ripe[1]) <= 1, 14)) { face(s, ripe[0], ripe[2]); harvestAt(s, ripe[0], ripe[1], ripe[2]); task.done = true; } return; }
      if (!s.inv.seeds) { task.done = true; return; }
      if (get(fx, fy, fz) === T.AIR && (get(fx, fy - 1, fz) === T.GROUND || get(fx, fy - 1, fz) === T.FARMLAND)) { s.sel = "seeds"; placeFront(s, fx, fy, fz, souls); }
      else { s.dir = (s.dir + 1) % 4; }
      if (task.t > 30) task.done = true;
      return;
    }
    case SK.LIGHT: {
      if (!s.inv.torch) { task.done = true; return; }
      s.sel = "torch"; placeFront(s, fx, fy, fz, souls);
      if (!s.inv.torch || lit(s.x, s.y, s.z) || task.t > 4) task.done = true;
      else s.dir = (s.dir + 1) % 4;
      return;
    }
    case SK.EXPLORE: default: {
      if (!task.goal) { const a = Math.random() * 6.28, r = 12 + Math.random() * 12; task.goal = [Math.round(s.x + Math.cos(a) * r), Math.round(s.z + Math.sin(a) * r)]; }
      const [gx, gz] = task.goal;
      if (goTo(s, task, (x, y, z) => Math.abs(x - gx) + Math.abs(z - gz) <= 2, 26) || task.t > 80) task.done = true;
      return;
    }
  }
}
