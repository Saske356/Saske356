// =====================================================================
//  Геном. У каждого человека две копии каждого гена — от матери и от отца.
//  Признаки (фенотип) получаются из генов по правилам доминирования и сложения,
//  плюс случайность развития (среда). Пол — хромосомы X/Y.
// =====================================================================

const R = Math.random;
const pick = (a) => a[Math.floor(R() * a.length)];

// Количественные признаки: по 4 гена, у каждого две копии (0/1). Чем больше «единиц», тем сильнее признак.
export const POLY = ["food", "pain", "fear", "cur", "soc", "emp", "agr", "att", "lib", "dil", "mag", "life", "height", "fert"];
export const LOCI = 4;
export const POLY_RU = {
  food: "аппетит", pain: "чувствительность к боли", fear: "страх темноты", cur: "любопытство", soc: "тяга к людям",
  emp: "сочувствие", agr: "агрессия", att: "привязанность", lib: "влечение", dil: "трудолюбие", mag: "дар маны",
  life: "долголетие", height: "рост", fert: "плодовитость",
};

// Первые люди: аллели случайны, но с частотами «популяции»
export function randomGenome(sex = null) {
  const g = { poly: {}, sex: [ "X", sex === null ? (R() < 0.5 ? "X" : "Y") : sex === 0 ? "Y" : "X" ] };
  for (const k of POLY) g.poly[k] = Array.from({ length: LOCI }, () => [R() < 0.5 ? 1 : 0, R() < 0.5 ? 1 : 0]);
  g.abo = [pick(["A", "B", "O", "O"]), pick(["A", "B", "O", "O"])];
  g.eye = [R() < 0.6 ? "B" : "b", R() < 0.6 ? "B" : "b"];      // карие (B) доминируют над голубыми (b)
  g.dis = [R() < 0.12 ? "d" : "D", R() < 0.12 ? "d" : "D"];    // наследственная болезнь — проявляется только при dd
  g.twin = [R() < 0.15 ? "T" : "t", R() < 0.15 ? "T" : "t"];   // склонность к двойням (действует у матери)
  return g;
}

// Половые клетки: из каждой пары — одна копия; иногда — мутация
const gamete = (pair) => pair[Math.floor(R() * 2)];
const mutate01 = (v) => (R() < 0.004 ? 1 - v : v);
export function childGenome(mom, dad) {
  const g = { poly: {} };
  for (const k of POLY) g.poly[k] = Array.from({ length: LOCI }, (_, i) => [mutate01(gamete(mom.poly[k][i])), mutate01(gamete(dad.poly[k][i]))]);
  g.sex = [gamete(mom.sex), gamete(dad.sex)];
  g.abo = [gamete(mom.abo), gamete(dad.abo)];
  g.eye = [gamete(mom.eye), gamete(dad.eye)];
  g.dis = [R() < 0.002 ? "d" : gamete(mom.dis), R() < 0.002 ? "d" : gamete(dad.dis)];
  g.twin = [gamete(mom.twin), gamete(dad.twin)];
  return g;
}

// Фенотип: что из генов проявилось
export function express(g) {
  const sum = (k) => g.poly[k].reduce((a, [x, y]) => a + x + y, 0) / (LOCI * 2);
  const env = () => (R() - 0.5) * 0.25; // развитие, питание, случайность
  const p = {};
  for (const k of ["food", "pain", "fear", "cur", "soc", "emp", "agr", "att", "lib", "dil", "mag"]) p[k] = Math.max(0, Math.min(1, sum(k) * 0.85 + 0.075 + env()));
  p.sex = g.sex.includes("Y") ? 0 : 1;
  p.sick = g.dis[0] === "d" && g.dis[1] === "d";
  p.carrier = !p.sick && g.dis.includes("d");
  p.life = Math.round(48 + sum("life") * 40 + env() * 20 - (p.sick ? 22 : 0));
  p.height = +(0.9 + sum("height") * 0.18 + (p.sex === 0 ? 0.05 : 0) + env() * 0.05).toFixed(3);
  p.fert = 0.4 + sum("fert") * 0.8;
  p.twins = g.twin.filter((x) => x === "T").length;
  const a = g.abo.slice().sort().join("");
  p.blood = a === "OO" ? "O" : a === "AB" ? "AB" : a.includes("A") ? "A" : "B";
  p.eye = g.eye.includes("B") ? "карие" : "голубые";
  return p;
}

// Для людей из старых версий (генома ещё не было) — подобрать геном под их признаки
export function genomeFromTraits(ge) {
  const g = randomGenome(ge.sex ?? null);
  for (const k of ["food", "pain", "fear", "cur", "soc", "emp", "agr", "att", "lib", "dil", "mag"]) {
    const target = Math.round((ge[k] ?? 0.5) * LOCI * 2);
    let n = 0;
    g.poly[k] = Array.from({ length: LOCI }, () => [0, 0].map(() => (n++ < target ? 1 : 0)));
  }
  return g;
}

export function bloodCompatible(child, mom, dad) {
  // может ли у этой пары родиться ребёнок с такой группой крови (по аллелям родителей)
  const can = new Set();
  for (const a of mom.abo) for (const b of dad.abo) {
    const t = [a, b].sort().join("");
    can.add(t === "OO" ? "O" : t === "AB" ? "AB" : t.includes("A") ? "A" : "B");
  }
  return can.has(express(child).blood);
}
