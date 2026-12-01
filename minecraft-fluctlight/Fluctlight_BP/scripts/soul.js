// =====================================================================
//  Душа: тело, чувства, влечения, действия, рождение и смерть.
//  Душа не знает, что она душа. Для неё это просто жизнь.
// =====================================================================
import * as NN from "./nn.js";
import { Z, T, TN, W, D, get, set, solid, lit, sheltered, isNight, I, inside, standable, surfaceY, exposed, nearType, KINDS, CMD_DEFS, NSYM, creatureMove } from "./grid.js";

// Общее состояние мира душ (сохраняется)
export const M = {
  souls: new Map(), nextId: 1, year: 0, births: 0, maxGen: 1,
  deaths: {}, chronicle: [], firsts: {}, cmds: [], syl: [], lang: [], flags: {}, events: [],
  people: {},   // архив всех людей, когда-либо живших (для родословной)
  hist: [],     // летопись в числах: по годам
  trade: {},    // что люди отдают чужим и что получают взамен
};
export const hooks = { onCommand: null, onChronicle: null, onUtter: null, onHitGod: null };

export function chronicle(text, loud = false) {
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

export const ACT = ["идти вперёд", "идти налево", "идти направо", "идти назад", "ломать", "ставить", "собирать", "есть", "бить", "дарить", "мастерить", "выбрать вещь", "отдыхать", "сблизиться", "писать"];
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
const FOOD = { cooked_meat: 0.5, bread: 0.4, meat: 0.22, apple: 0.18, berries: 0.15, wheat: 0.06, elixir: 0.1 };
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
export const genName = () => pick(SYL1) + pick(SYL2) + (Math.random() < 0.35 ? pick(SYL2) : "");

// ---------------------------------------------------------------------
//  Гены — всё случайно, без «баланса»
// ---------------------------------------------------------------------
const DRIVES = ["food", "pain", "fear", "cur", "soc", "emp", "agr", "att", "lib"];
export const DRIVE_RU = { food: "голод", pain: "боль", fear: "страх темноты", cur: "любопытство", soc: "тяга к людям", emp: "сочувствие", agr: "агрессия", att: "привязанность к семье", lib: "тяга к близости", mag: "дар маны" };
export const GOD_ID = -1;
export const look = (g) => (g.sex || 0) * 24 + (g.skin || 0) * 6 + (g.hair || 0);
// Текстуры: 0..6 — основатели, 7 — облик Вождя, 8..55 — сгенерированные внешности
export const N_FOUNDERS = 7, GOD_LOOK = 7, GEN_LOOK0 = 8;
export const headOf = (g) => g.head ?? GEN_LOOK0 + look(g);
export const bodyOf = (g) => g.body ?? GEN_LOOK0 + look(g);
export function randomGenes() {
  const g = {};
  for (const k of DRIVES) g[k] = Math.random();
  g.temp = rnd(0.4, 1.6);      // насколько непредсказуемы поступки
  g.lr = rnd(0.002, 0.03);     // как быстро учится
  g.life = rnd(40, 90);        // сколько лет отпущено телу
  g.rx = { eat: rnd(0, 3), use: rnd(0, 3), flee: rnd(0, 2), rest: rnd(0, 2), mate: rnd(0, 3) }; // врождённые рефлексы
  g.mag = Math.random();       // дар маны
  g.sex = Math.random() < 0.5 ? 0 : 1;          // 0 — мужчина, 1 — женщина
  g.skin = Math.floor(Math.random() * 4);       // цвет кожи
  g.hair = Math.floor(Math.random() * 6);       // цвет волос
  g.iw = NN.randomWeights();   // врождённое устройство мозга
  return g;
}
export function childGenes(a, b) {
  const g = {}, mut = (v, s, lo, hi) => clamp(v + (Math.random() < 0.04 ? rnd(-0.6, 0.6) : rnd(-s, s)), lo, hi);
  const mix = (k) => (Math.random() < 0.5 ? a[k] : b[k]);
  for (const k of DRIVES) g[k] = mut(mix(k), 0.08, 0, 1);
  g.temp = mut(mix("temp"), 0.1, 0.2, 2.5);
  g.lr = mut(mix("lr"), 0.003, 0.0005, 0.06);
  g.life = mut(mix("life"), 4, 20, 140);
  g.rx = {};
  for (const k of ["eat", "use", "flee", "rest", "mate"]) g.rx[k] = mut(Math.random() < 0.5 ? (a.rx[k] ?? 1) : (b.rx[k] ?? 1), 0.2, 0, 4);
  g.mag = mut(mix("mag") ?? Math.random(), 0.08, 0, 1);
  g.sex = Math.random() < 0.5 ? 0 : 1;
  g.skin = Math.random() < 0.05 ? Math.floor(Math.random() * 4) : (mix("skin") ?? 0);
  g.hair = Math.random() < 0.05 ? Math.floor(Math.random() * 6) : (mix("hair") ?? 0);
  // голова (волосы, лицо) — от одного родителя, одежда — от другого; редко всё от одного
  const hp = Math.random() < 0.5 ? a : b, bp = Math.random() < 0.9 ? (hp === a ? b : a) : hp;
  g.head = headOf(hp); g.body = bodyOf(bp);
  g.iw = NN.mutateWeights(a.iw, b.iw);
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
    this.inv[item] = (this.inv[item] || 0) + n;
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
  const b = nearest(s, Z.beasts, 16); if (b) v.set(rel(s, b.x, b.z), 36);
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
  s.age += 1 / 240;
  s.mana = Math.min(s.maxMana(), (s.mana || 0) + 0.01 + (s.ge.mag ?? 0.5) * 0.02);
  if (s.shield > 0) s.shield--;
  // тело
  if (s.isInfant()) {
    const mom = s.par.map((pid) => byId.get(pid)).find((p) => p && p.sex() === 1);
    const parentNear = s.par.some((pid) => { const p = byId.get(pid); return p && Math.abs(p.x - s.x) + Math.abs(p.z - s.z) <= 2; });
    const nursing = mom && Math.abs(mom.x - s.x) + Math.abs(mom.z - s.z) <= 2;
    s.hunger = clamp(s.hunger + (nursing ? -0.004 : 0.0025), 0, 1);
    if (nursing) { mom.hunger = Math.min(1, mom.hunger + 0.0012); mom.rAcc += 0.01 * mom.ge.att; }
    if (s.hunger >= 1) s.hurt(0.05, null, "famine");
    s.th = parentNear ? "Тепло... рядом кто-то родной." : s.hunger > 0.6 ? "Плачет от голода." : "Спит.";
    return;
  }
  s.hunger = clamp(s.hunger + (s.isChild() ? 1 / 1000 : 1 / 800), 0, 1);
  s.fatigue = clamp(s.fatigue + 1 / 420, 0, 1);
  if (s.hunger >= 1) s.hurt(0.05, null, "famine");
  // безусловный рефлекс: сильный голод + еда в руках = съесть
  if (s.hunger > 0.6 && Object.keys(FOOD).some((k) => s.inv[k])) eat(s);
  const here = get(s.x, s.y, s.z);
  if (here === T.FIRE) { s.hurt(2, null, "fire"); s.th = "Горю!"; }
  else if (here === T.LAVA) { s.hurt(6, null, "fire"); s.th = "Жжёт!"; }
  if (get(s.x, s.y + 1, s.z) === T.WATER) { s.breath--; if (s.breath < 0) s.hurt(1, null, "drown"); } else s.breath = 20;
  if (s.age > s.ge.life) s.hurt(0.03, null, "age");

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
  if ((s.royal || M.god?.spouse === s.id) && Z.gods.some((q) => Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 4)) raw += 0.02 * g.att;
  let emp = 0;
  for (const o of near) emp += o.lastR;
  const r = raw + (near.length ? g.emp * 0.35 * emp / near.length : 0);
  s.lastR = raw; s.rAcc = 0; s.pain *= 0.5;
  s.mood = s.mood * 0.97 + r * 0.03;

  // чтение: книга звучит в голове, звук за звуком
  if (s.readQ && s.readQ.length) { s.heard = s.readQ.shift(); s.heardAge = 0; s.heardFrom = -2; }
  // экономия: далёкие от Наблюдателя души думают через шаг и продолжают начатое
  if (lazy && (Z.step & 1)) {
    s.lastR = raw; s.rAcc = 0; s.pain *= 0.5;
    if (s.lastA <= A_BACK || s.lastA === A_REST) doAction(s, s.lastA, souls, byId);
    return;
  }
  // ---- мысль ----
  const bias = new Float32Array(NN.NM);
  const hasFood = sens[39] > 0;
  bias[A_EAT] = g.rx.eat * s.hunger * (hasFood ? 1 : 0);
  bias[A_USE] = g.rx.use * sens[11];
  if (sens[35] > 0.2) bias[A_BACK] += g.rx.flee * sens[35] * 2;
  bias[A_REST] = g.rx.rest * s.fatigue * s.fatigue;
  if (sens[66] && !s.isChild()) bias[A_MATE] = (g.rx.mate || 0) * g.lib; // влечение к человеку другого пола перед собой
  const prev = s.tr;
  const tr = NN.think(s.brain, sens, bias, g.temp);
  NN.learn(s.brain, prev, r, tr.V, g.lr);
  s.tr = tr;
  s.lastA = tr.aM;
  for (let k = 0; k < NN.NM; k++) s.act[k] *= 0.995;
  s.act[tr.aM] += 0.005;

  // ---- подражание: дети повторяют за взрослыми рядом ----
  if (s.isChild() && near.length && Math.random() < 0.3) {
    const adult = near.find((o) => !o.isChild() && o.lastR > 0);
    if (adult) NN.imitate(s.brain, tr, adult.lastA, 0.02 * (0.3 + g.att + g.soc));
  }

  // ---- голос ----
  s.heardAge++;
  if (tr.aS > 0) speak(s, tr.aS - 1, souls);
  else {
    if (s.said.length && s.said[s.said.length - 1] !== -1) s.said.push(-1);
    if (s.utt.length) { if (hooks.onUtter) hooks.onUtter(s, s.utt); s.utt = []; }
  }
  if (s.said.length > 10) s.said.splice(0, s.said.length - 10);

  // ---- действие ----
  doAction(s, tr.aM, souls, byId);
  think(s, r, night);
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
  if (s.lastA === A_GIVE) c.add("держи");
  if (s.lastA === A_MATE) c.add("люблю");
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
    case "smite": { const v = whoAt(souls, fx, fy, fz) || whoAt(Z.beasts, fx, fy, fz) || whoAt(Z.shades, fx, fy, fz) || whoAt(Z.mobs, fx, fy, fz); if (v) { if (v.real) { if (hooks.onHitMob) hooks.onHitMob(s, v, 8); } else if (v.hurt) v.hurt(8, s, "murder"); else v.hp -= 8; } break; }
    case "stone": if (get(fx, fy, fz) === T.AIR) set(fx, fy, fz, T.COBBLE); break;
    case "water": if (get(fx, fy, fz) === T.AIR && solid(get(fx, fy - 1, fz))) set(fx, fy, fz, T.WATER); break;
    case "fire": {
      const v = whoAt(souls, fx, fy, fz) || whoAt(Z.beasts, fx, fy, fz) || whoAt(Z.shades, fx, fy, fz);
      if (v) { if (v.hurt) v.hurt(5, s, "murder"); else v.hp -= 6; }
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
  else if (solid(get(nx, ny, nz)) && !solid(get(nx, ny + 1, nz)) && !solid(get(nx, ny + 2, nz)) && !solid(get(s.x, s.y + 2, s.z))) ty = ny + 1;
  if (ty === null || !inside(nx, ty, nz)) return;
  let fall = 0;
  while (ty > 0 && !solid(get(nx, ty - 1, nz)) && get(nx, ty - 1, nz) !== T.WATER && fall < 20) { ty--; fall++; }
  s.x = nx; s.y = ty; s.z = nz;
  if (fall > 3 && get(nx, ty, nz) !== T.WATER) s.hurt((fall - 3) * 2, null, "fall");
  // как в Minecraft: проходя сквозь спелый куст, ягоды сами собираются
  const bi = I(nx, ty, nz);
  if (get(nx, ty, nz) === T.BUSH && Z.bushes.get(bi) === 0) { s.give("berries", 3); Z.bushes.set(bi, 80); Z.dirty.add(bi); first("gather", `${s.name} собрал ягоды.`); }
  const key = I(nx, ty, nz);
  if (!s.visit.includes(key)) { s.visit.push(key); if (s.visit.length > 60) s.visit.shift(); s.rAcc += 0.03 * s.ge.cur; }
}

function breakFront(s, fx, fy, fz) {
  let tx = fx, ty = fy, tz = fz, t = get(fx, fy, fz);
  if (t === T.AIR || t === T.WATER) { ty = fy + 1; t = get(fx, ty, fz); }
  if (t === T.AIR || t === T.WATER) { ty = fy - 1; t = get(fx, ty, fz); }
  if (t === T.AIR || t === T.WATER || t === T.FIXED || !inside(tx, ty, tz)) return;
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
  s.stats.broken++;
  if (t === T.LOG) first("wood", `${s.name} добыл дерево.`);
  if (t === T.STONE || t === T.COBBLE) first("stone", `${s.name} отколол камень.`);
}

function placeFront(s, fx, fy, fz, souls) {
  const it = s.sel;
  if (!it || !s.inv[it]) return;
  const occupied = (x, y, z) => souls.some((o) => o.x === x && o.z === z && (o.y === y || o.y + 1 === y));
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
  let ty = null;
  if (get(fx, fy, fz) === T.AIR && !occupied(fx, fy, fz)) ty = fy;
  else if (get(fx, fy + 1, fz) === T.AIR && !occupied(fx, fy + 1, fz)) ty = fy + 1;
  if (ty === null || !inside(fx, ty, fz)) return;
  if (t === T.TORCH && !solid(get(fx, ty - 1, fz))) return;
  s.take(it); set(fx, ty, fz, t);
  s.stats.placed++;
  if (t === T.TORCH) first("torch", `${s.name} поставил факел — свет во тьме.`);
  else if (t === T.DOOR) first("door", `${s.name} поставил дверь.`);
  else if (t === T.FURNACE) first("furnace_place", `${s.name} сложил печь.`);
  else first("build", `${s.name} поставил ${ITEM_RU[it]} своими руками.`);
}

function useFront(s, fx, fy, fz, souls) {
  const i = I(fx, fy, fz), t = get(fx, fy, fz);
  if (t === T.BUSH && Z.bushes.get(i) === 0) { s.give("berries", 3); Z.bushes.set(i, 80); Z.dirty.add(i); first("gather", `${s.name} сорвал ягоды.`); return; }
  if (t === T.CROP && Z.crops.get(i) >= 7) {
    s.give("wheat", 2); s.give("seeds", 1 + (Math.random() < 0.5 ? 1 : 0)); set(fx, fy, fz, T.AIR);
    first("harvest", `${s.name} собрал урожай пшеницы.`); return;
  }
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

function eat(s) {
  let it = s.sel && FOOD[s.sel] ? s.sel : Object.keys(FOOD).find((k) => s.inv[k]);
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
  if (god) {
    s.rAcc += dmg * 0.4 * s.agr();
    if (hooks.onHitGod) hooks.onHitGod(s, god, dmg);
    first("defy", `${s.name} поднял руку на Бога.`);
    return;
  }
  const o = whoAt(souls, fx, fy, fz);
  if (o && o !== s) {
    o.hurt(dmg, s, "murder");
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

export function conceiveWithGod(s) {
  if (!M.god || s.preg || s.isChild() || s.sex() !== 1) return false;
  s.preg = { due: Z.step + 72, other: GOD_ID, otherName: M.god.name, otherGen: 0, ge: childGenes(s.ge, M.god.ge) };
  s.remember("Во мне растёт дитя Бога.");
  s.rAcc += 3 * s.ge.lib;
  return true;
}
function mate(s, fx, fy, fz, souls, byId) {
  if (M.god && M.god.spouse === s.id && s.sex() === 1 && Z.gods.some((q) => Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 1)) {
    if (conceiveWithGod(s)) { first("heir", `${s.name}, супруга Вождя, понесла наследника.`); return; }
  }
  // сблизиться можно с тем, кто стоит рядом (спереди, сбоку или вплотную), — предпочтительно с человеком другого пола
  const adj = souls.filter((q) => q !== s && !q.isChild() && Math.abs(q.x - s.x) + Math.abs(q.z - s.z) <= 1 && Math.abs(q.y - s.y) <= 1);
  const o = adj.find((q) => q.sex() !== s.sex()) || adj[0] || whoAt(souls, fx, fy, fz);
  if (!o || o === s || s.isChild() || o.isChild()) return;
  s.mate = { id: o.id, step: Z.step };
  if (o.sex() === s.sex()) { s.rAcc += 0.5 * s.ge.lib * o.ge.soc; return; } // близость без зачатия
  // взаимность: другой тоже недавно тянулся к близости — или сам расположен к этому
  const willing = (o.mate && Z.step - o.mate.step <= 60) || Math.random() < (o.spouse === s.id ? 0.6 : 0.1) + o.ge.lib * 0.4;
  if (willing) {
    s.rAcc += 3 * s.ge.lib; o.rAcc += 3 * o.ge.lib;
    s.mate = o.mate = null;
    bond(s, o);
    const carrier = s.sex() === 1 ? s : o, other = carrier === s ? o : s;
    if (carrier.preg || carrier.hunger > 0.85 || carrier.age > carrier.ge.life * 0.85 || (carrier.lastBirth && M.year - carrier.lastBirth < 1.5)) return;
    if (souls.length >= 300) return;
    carrier.preg = { due: Z.step + 72, other: other.id, otherName: other.name, otherGen: other.gen, ge: childGenes(carrier.ge, other.ge) };
    if (!s.kin.includes(o.id)) s.kin.push(o.id);
    if (!o.kin.includes(s.id)) o.kin.push(s.id);
    s.remember(`Я и ${o.name}... мы стали близки.`); o.remember(`Я и ${s.name}... мы стали близки.`);
  }
}
function bond(s, o) {
  if (s.spouse === o.id) { s.bond = (s.bond || 0) + 1; o.bond = (o.bond || 0) + 1; return; }
  const sFree = s.spouse == null || !M.souls.has(s.spouse), oFree = o.spouse == null || !M.souls.has(o.spouse);
  if (sFree && oFree) {
    s.spouse = o.id; o.spouse = s.id; s.bond = 1; o.bond = 1;
    s.remember(`${o.name} теперь мой ${o.sex() === 1 ? "жена" : "муж"}.`); o.remember(`${s.name} теперь мой ${s.sex() === 1 ? "жена" : "муж"}.`);
    M.marriages = (M.marriages || 0) + 1;
    first("marriage", `${s.name} и ${o.name} стали первой супружеской парой.`);
  } else {
    // измена: близость не с супругом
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
    const other = byId.get(p.other) || { id: p.other, name: p.otherName, gen: p.otherGen, royal: p.other === GOD_ID };
    const c = Soul.create({ x: s.x, y: s.y, z: s.z, age: 0, genes: p.ge, parents: [s, other] });
    c.hunger = 0.2;
    s.kids.push(c.id); s.kin.push(c.id); s.stats.kids++;
    if (byId.get(p.other)) { other.kids.push(c.id); other.kin.push(c.id); other.stats.kids++; }
    c.kin.push(...s.kin.filter((k) => k !== c.id).slice(-6));
    M.births++;
    s.remember(`У меня родился ребёнок — ${c.name}.`);
    s.rAcc += 2 * s.ge.att;
    if (M.births === 1) first("birth", `Родился первый ребёнок: ${c.name}, дитя ${s.name} и ${other.name}.`);
    if (p.other === GOD_ID) chronicle(`§6Родился наследник Вождя — ${c.name}, дитя ${s.name}.`, true);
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
  if (Math.random() > 0.15) return;
  const opts = [];
  if (s.pain > 1.5) opts.push([s.pain, s.lastAttacker ? `Больно! За что?..` : "Больно..."]);
  if (s.hunger > 0.6) opts.push([s.hunger * 3, pick(["Я голоден.", "Где найти еду?", "Живот сводит от голода."])]);
  if (night && !lit(s.x, s.y, s.z) && s.ge.fear > 0.5) opts.push([s.ge.fear * 2, pick(["Темно... страшно.", "Что-то движется во тьме.", "Хочу, чтобы скорее рассвело."])]);
  if (s.fatigue > 0.7) opts.push([s.fatigue * 2, "Как же я устал."]);
  if (s.lastHit && s.ge.agr > 0.6 && s.ge.emp < 0.3) opts.push([1.5, pick(["Мне понравилось бить.", "Слабые должны бояться меня.", "Чувствую силу."])]);
  if (s.ge.soc > 0.6 && r < 0) opts.push([1, "Мне одиноко."]);
  if (s.ge.cur > 0.7) opts.push([0.8, pick(["Что там, за краем мира?", "Почему солнце уходит?", "Интересно, из чего сделан камень?", "Почему мы умираем?"])]);
  if (s.mood > 0.05) opts.push([0.7, pick(["Сегодня хороший день.", "Жить — хорошо.", "Я счастлив."])]);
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
  const a = s.act, tot = a.reduce((x, y) => x + y, 0) || 1, f = (i) => a[i] / tot;
  if (f(A_HIT) > 0.18 && (s.stats.kills || s.stats.shades)) return "Воин";
  if (f(A_HIT) > 0.18) return "Драчун";
  if (f(A_GIVE) > 0.08 || s.stats.gifts > 10) return "Добряк";
  if (f(A_PLACE) > 0.12 && s.stats.placed > 20) return "Строитель";
  if (f(A_CRAFT) > 0.06 && s.stats.crafts > 5) return "Мастер";
  if (f(A_BREAK) > 0.2) return "Добытчик";
  if (f(A_USE) > 0.12) return "Собиратель";
  if (f(A_REST) > 0.3) return "Соня";
  if (f(A_FWD) + f(A_LEFT) + f(A_RIGHT) + f(A_BACK) > 0.6) return "Странник";
  return s.age < 12 ? "Ребёнок" : "Обычный";
}
