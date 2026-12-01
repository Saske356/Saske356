// Мозг души: гены, обучение с подкреплением (Q-обучение) и наследование.
// Здесь НЕТ правил вида «если голодно — иди охотиться». Душа сама узнаёт,
// какие действия в какой ситуации приносят ей удовлетворение, а какие — боль.

export const ACT = ["wood", "mine", "build", "farm", "hunt", "research", "heal", "teach", "explore", "guard", "rest", "steal", "attack"];
export const ACT_RU = ["рубить лес", "добывать камень", "строить", "растить еду", "охотиться", "заниматься наукой", "лечить", "учить детей", "исследовать мир", "охранять", "отдыхать", "воровать", "нападать"];
export const A = Object.fromEntries(ACT.map((a, i) => [a, i]));
export const NA = ACT.length;
// Состояние, которое видит душа: еда (3) × опасность (2) × есть раненые (2) × тесно жить (2)
export const NS = 24;
export const encodeState = (food, danger, injured, crowded) => ((food * 2 + danger) * 2 + injured) * 2 + crowded;
export function decodeState(s) {
  return { crowded: s & 1, injured: (s >> 1) & 1, danger: (s >> 2) & 1, food: s >> 3 };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

// --- гены ---
// int — ум, cur — любопытство, emp — сочувствие, agr — агрессия, dil — трудолюбие,
// cou — храбрость, stb — душевная устойчивость, soc — общительность, grd — жадность,
// lr — скорость обучения, eps — склонность пробовать новое
export const GENES = ["int", "cur", "emp", "agr", "dil", "cou", "stb", "soc", "grd"];
export function randomGenes() {
  const g = {};
  for (const k of GENES) g[k] = clamp(0.5 + gauss() * 0.45, 0, 1);
  g.lr = rnd(0.08, 0.35);
  g.eps = rnd(0.04, 0.2);
  return g;
}
export function childGenes(a, b, mutation = 0.12) {
  const g = {};
  for (const k of [...GENES, "lr", "eps"]) {
    const base = Math.random() < 0.5 ? a[k] : b[k];
    let v = (base * 0.7 + ((a[k] + b[k]) / 2) * 0.3) + gauss() * mutation;
    if (Math.random() < 0.03) v = Math.random(); // редкая сильная мутация
    g[k] = k === "lr" ? clamp(v, 0.03, 0.5) : k === "eps" ? clamp(v, 0.01, 0.35) : clamp(v, 0, 1);
  }
  return g;
}
export function randomInstincts() { return ACT.map(() => rnd(-0.3, 0.3)); }
export function childInstincts(a, b) { return ACT.map((_, i) => clamp((Math.random() < 0.5 ? a[i] : b[i]) + gauss() * 0.1, -1, 1)); }

// Врождённая склонность — только стартовый толчок; со временем опыт (Q) её перевешивает
function prior(g, a) {
  switch (ACT[a]) {
    case "attack": return (g.agr - g.emp) * 1.2 - 0.6 + (1 - g.stb) * 0.4;
    case "steal": return (g.grd - g.emp) * 0.9 - 0.4;
    case "heal": return g.emp * 0.6 - 0.1;
    case "research": return g.int * 0.5 + g.cur * 0.3 - 0.2;
    case "explore": return g.cur * 0.5 - 0.1;
    case "guard": return g.cou * 0.4 + g.emp * 0.2 - 0.2;
    case "teach": return g.emp * 0.3 + g.soc * 0.3 - 0.2;
    case "rest": return (1 - g.dil) * 0.5 - 0.1;
    case "hunt": return g.cou * 0.3 + g.agr * 0.2;
    default: return g.dil * 0.3;
  }
}

export function newQ(parents) {
  const q = new Array(NS * NA).fill(0);
  if (parents && parents.length) {
    // «воспитание»: ребёнок перенимает половину выученного родителями
    for (let i = 0; i < q.length; i++) q[i] = parents.reduce((s, p) => s + (p.q[i] || 0), 0) / parents.length * 0.5;
  }
  return q;
}

// --- выбор действия ---
export function choose(soul, s, allowed) {
  const g = soul.ge;
  const madness = (1 - g.stb) * (1 - g.stb) * 0.35;
  if (Math.random() < g.eps + madness) return allowed[Math.floor(Math.random() * allowed.length)];
  let best = allowed[0], bv = -1e9;
  const base = s * NA;
  for (const a of allowed) {
    const v = soul.q[base + a] + soul.ins[a] * 0.4 + prior(g, a) + Math.random() * 0.15;
    if (v > bv) { bv = v; best = a; }
  }
  return best;
}

// --- награда: что для ЭТОЙ души хорошо или плохо, зависит от её генов ---
// out: self — личная выгода, social — польза другим, thrill — острые ощущения,
// know — новое знание, effort — усталость, pain — боль, shame — позор/наказание
export function reward(soul, out) {
  const g = soul.ge;
  let r = (out.self || 0) * (0.5 + g.grd * 0.8)
    + (out.social || 0) * (0.1 + g.emp * 1.3 + g.soc * 0.3)
    + (out.thrill || 0) * (g.agr * 2.2 - g.emp * 1.4 + (1 - g.stb) * 0.9)
    + (out.know || 0) * (0.1 + g.cur * 0.9 + g.int * 0.5)
    - (out.effort || 0) * (0.55 - g.dil * 0.5)
    - (out.pain || 0) * (1.3 - g.cou * 0.7)
    - (out.shame || 0) * (0.3 + g.emp * 1.2 + g.soc * 0.5);
  r += soul.pen || 0;
  soul.pen = 0;
  return clamp(r, -8, 8);
}

export function learn(soul, s, a, r, s2) {
  const base2 = s2 * NA;
  let mx = -1e9;
  for (let i = 0; i < NA; i++) mx = Math.max(mx, soul.q[base2 + i]);
  const i = s * NA + a;
  soul.q[i] = clamp(soul.q[i] + soul.ge.lr * (r + 0.5 * mx - soul.q[i]), -8, 8);
  soul.ar = (soul.ar || 0) * 0.95 + r * 0.05;
  soul.r[a] = (soul.r[a] || 0) * 0.98 + 1;
}

// --- кем стала душа ---
const ROLE = ["Лесоруб", "Шахтёр", "Строитель", "Фермер", "Охотник", "Учёный", "Врач", "Учитель", "Путешественник", "Страж", "Бездельник", "Вор", "Убийца"];
export function roleOf(soul) {
  if (soul.age < 1) return "Зерно души";
  if (soul.k >= 3) return soul.k >= 8 ? "Серийный убийца" : "Убийца";
  let best = 10, bv = -1;
  soul.r.forEach((v, i) => { if (v > bv) { bv = v; best = i; } });
  if (bv < 2) return soul.age < 14 ? "Ребёнок" : "Ищет себя";
  if (best === 12) return soul.k > 0 ? "Убийца" : "Задира";
  if (best === 5 && soul.d > 0) return "Великий учёный";
  if (best === 6 && soul.h > 80) return "Великий целитель";
  return ROLE[best];
}
export function personality(soul) {
  const g = soul.ge, t = [];
  if (g.emp < 0.18 && g.agr > 0.65) t.push("психопат");
  else if (g.agr > 0.8) t.push("вспыльчивый");
  if (g.stb < 0.15) t.push("безумец");
  else if (g.stb < 0.3) t.push("неуравновешенный");
  if (g.int > 0.88) t.push("гений");
  if (g.emp > 0.85) t.push("праведник");
  if (g.grd > 0.82) t.push("алчный");
  if (g.cou > 0.85) t.push("отважный");
  else if (g.cou < 0.12) t.push("трус");
  if (g.cur > 0.85) t.push("мечтатель");
  if (g.dil > 0.85) t.push("трудоголик");
  else if (g.dil < 0.12) t.push("лентяй");
  return t.length ? t.join(", ") : "обычная душа";
}

// Чему душа научилась: лучшие действия в типичных ситуациях
export function lessons(soul) {
  const sit = [
    ["Когда голодно", encodeState(0, 0, 0, 0)],
    ["Когда сыто и спокойно", encodeState(2, 0, 0, 0)],
    ["Когда опасно", encodeState(1, 1, 0, 0)],
    ["Когда есть раненые", encodeState(1, 0, 1, 0)],
    ["Когда негде жить", encodeState(1, 0, 0, 1)],
  ];
  const out = [];
  for (const [label, s] of sit) {
    let best = -1, bv = 0.25;
    for (let a = 0; a < NA; a++) if (soul.q[s * NA + a] > bv) { bv = soul.q[s * NA + a]; best = a; }
    let worst = -1, wv = -0.5;
    for (let a = 0; a < NA; a++) if (soul.q[s * NA + a] < wv) { wv = soul.q[s * NA + a]; worst = a; }
    if (best >= 0 || worst >= 0)
      out.push(`${label}: ${best >= 0 ? "лучше " + ACT_RU[best] + ` (${bv.toFixed(1)})` : "не знаю, что делать"}${worst >= 0 ? `; нельзя ${ACT_RU[worst]} (${wv.toFixed(1)})` : ""}`);
  }
  return out;
}

// --- сжатие таблицы опыта для сохранения ---
const ALPH = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+-_";
export function qToStr(q) {
  let s = "";
  for (const v of q) s += ALPH[Math.round((clamp(v, -8, 8) + 8) * 4)];
  return s;
}
export function strToQ(s) {
  const q = new Array(NS * NA).fill(0);
  if (typeof s !== "string") return q;
  for (let i = 0; i < Math.min(s.length, q.length); i++) q[i] = ALPH.indexOf(s[i]) / 4 - 8;
  return q;
}
