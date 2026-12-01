// =====================================================================
//  Мозг души. Две части:
//  • глубинная (врождённая): рекуррентный слой, который задают гены и меняет эволюция;
//  • обучаемая: связи «ощущения + мысли → действия и голос», которые меняются от опыта
//    всю жизнь (actor-critic со следами приемлемости и энтропией).
//  Никаких правил поведения — только веса.
// =====================================================================

export const NIN = 58;            // сигналы органов чувств
export const NH = 16;             // глубинные нейроны (и память о прошлом шаге)
export const NM = 14;             // движения тела
export const NSP = 9;             // голос: тишина + 8 звуков
export const NOUT = NM + NSP;
export const NX = NIN + NH + 1;   // вход глубинного слоя: чувства + прошлое состояние + смещение
export const NU = NIN + NH + 1;   // вход обучаемого слоя: чувства + глубинные нейроны + смещение
const S1 = NH * NX, S2 = NOUT * NU, SV = NU;
export const NW = S1 + S2 + SV;
const O2 = S1, OV = S1 + S2;
const GAMMA = 0.95, LAMBDA = 0.85, ENTROPY = 0.6;

const gauss = () => {
  let u = 0;
  while (u === 0) u = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
};

export function randomWeights() {
  const w = new Float32Array(NW);
  for (let j = 0; j < NH; j++) for (let i = 0; i < NX; i++)
    w[j * NX + i] = gauss() * (i >= NIN && i < NIN + NH ? 0.6 / Math.sqrt(NH) : 1.5 / Math.sqrt(NIN));
  for (let i = S1; i < NW; i++) w[i] = gauss() * 0.15;
  return w;
}
export function mutateWeights(a, b, rate = 0.05) {
  const w = new Float32Array(NW);
  for (let j = 0; j < NH; j++) { const src = Math.random() < 0.5 ? a : b; for (let i = 0; i < NX; i++) w[j * NX + i] = src[j * NX + i]; }
  for (let k = 0; k <= NOUT; k++) { const src = Math.random() < 0.5 ? a : b; for (let i = 0; i < NU; i++) w[S1 + k * NU + i] = src[S1 + k * NU + i]; }
  for (let i = 0; i < NW; i++) {
    if (Math.random() < 0.1) w[i] += gauss() * rate;
    if (Math.random() < 0.001) w[i] = gauss() * 0.5;
  }
  return w;
}

function softmax(z, off, n, temp, out) {
  let mx = -1e9;
  for (let k = 0; k < n; k++) mx = Math.max(mx, z[off + k]);
  let s = 0;
  for (let k = 0; k < n; k++) { const e = Math.exp((z[off + k] - mx) / temp); out[k] = e; s += e; }
  for (let k = 0; k < n; k++) out[k] /= s;
}
function sample(p, n) {
  let r = Math.random();
  for (let k = 0; k < n; k++) { r -= p[k]; if (r <= 0) return k; }
  return n - 1;
}

// Шаг мысли: ощущения → выбор действия и звука
export function think(brain, sens, bias, temp) {
  const w = brain.w, ctx = brain.ctx;
  const h = new Float32Array(NH);
  for (let j = 0; j < NH; j++) {
    const o = j * NX;
    let s = w[o + NX - 1];
    for (let i = 0; i < NIN; i++) s += w[o + i] * sens[i];
    for (let i = 0; i < NH; i++) s += w[o + NIN + i] * ctx[i];
    h[j] = Math.tanh(s);
  }
  const u = new Float32Array(NU);
  u.set(sens, 0); u.set(h, NIN); u[NU - 1] = 1;
  const z = new Float32Array(NOUT);
  for (let k = 0; k < NOUT; k++) {
    const o = O2 + k * NU;
    let s = 0;
    for (let i = 0; i < NU; i++) s += w[o + i] * u[i];
    z[k] = s + (k < NM ? bias[k] : 0);
  }
  let V = 0;
  for (let i = 0; i < NU; i++) V += w[OV + i] * u[i];
  const pM = new Float32Array(NM), pS = new Float32Array(NSP);
  softmax(z, 0, NM, temp, pM);
  softmax(z, NM, NSP, temp, pS);
  brain.ctx = h;
  return { u, pM, pS, aM: sample(pM, NM), aS: sample(pS, NSP), V };
}

// Обучение на опыте прошлого шага
export function learn(brain, tr, r, Vnext, lr) {
  if (!tr) return 0;
  const w = brain.w;
  if (!brain.eA) { brain.eA = new Float32Array(S2); brain.eV = new Float32Array(SV); }
  const eA = brain.eA, eV = brain.eV, dec = GAMMA * LAMBDA;
  const { u, pM, pS, aM, aS } = tr;
  for (let k = 0; k < NOUT; k++) {
    const g = k < NM ? (k === aM ? 1 : 0) - pM[k] : ((k - NM === aS ? 1 : 0) - pS[k - NM]) * 0.5;
    const o = k * NU;
    for (let i = 0; i < NU; i++) eA[o + i] = eA[o + i] * dec + g * u[i];
  }
  for (let i = 0; i < NU; i++) eV[i] = eV[i] * dec + u[i];
  let d = r + GAMMA * Vnext - tr.V;
  d = d > 2 ? 2 : d < -2 ? -2 : d;
  const la = lr * d, lv = lr * 2 * d;
  for (let i = 0; i < S2; i++) { const v = w[O2 + i] + la * eA[i]; w[O2 + i] = v > 6 ? 6 : v < -6 ? -6 : v; }
  for (let i = 0; i < SV; i++) { const v = w[OV + i] + lv * eV[i]; w[OV + i] = v > 10 ? 10 : v < -10 ? -10 : v; }
  // энтропия: поведение не каменеет в одном действии
  let H = 0;
  for (let k = 0; k < NM; k++) if (pM[k] > 1e-9) H -= pM[k] * Math.log(pM[k]);
  for (let k = 0; k < NM; k++) {
    const g = -pM[k] * (Math.log(pM[k] + 1e-9) + H) * lr * ENTROPY;
    const o = O2 + k * NU;
    for (let i = 0; i < NU; i++) w[o + i] += g * u[i];
  }
  return d;
}

// Подражание: ребёнок видит, что делает взрослый, и немного сдвигается к этому
export function imitate(brain, tr, target, rate) {
  if (!tr) return;
  const w = brain.w, { u, pM } = tr;
  for (let k = 0; k < NM; k++) {
    const g = ((k === target ? 1 : 0) - pM[k]) * rate;
    const o = O2 + k * NU;
    for (let i = 0; i < NU; i++) w[o + i] += g * u[i];
  }
}

// --- упаковка весов в текст (2 символа на вес, диапазон ±10) ---
const ALPH = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function packW(w) {
  let s = "";
  for (let i = 0; i < w.length; i++) {
    const v = Math.max(0, Math.min(4095, Math.round((Math.max(-10, Math.min(10, w[i])) + 10) / 20 * 4095)));
    s += ALPH[v >> 6] + ALPH[v & 63];
  }
  return s;
}
export function unpackW(s) {
  if (typeof s !== "string" || s.length < NW * 2) return randomWeights();
  const w = new Float32Array(NW);
  for (let i = 0; i < NW; i++) w[i] = (ALPH.indexOf(s[i * 2]) * 64 + ALPH.indexOf(s[i * 2 + 1])) / 4095 * 20 - 10;
  return w;
}
