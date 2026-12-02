// =====================================================================
//  Перевод языка душ. Значения звуков никто не задаёт: переводчик смотрит,
//  в каких ситуациях душа произносит звук, и сравнивает с тем, как часто
//  эти ситуации бывают вообще. Если звук устойчиво связан с ситуацией,
//  он переводится этим словом. Иначе — «…» (непонятно).
// =====================================================================
import { M } from "./soul.js";

export function meaning(sym) {
  const L = M.lang[sym], B = M.langBase;
  if (!L || !B || L.n < 25) return null;
  let best = null, bl = 1.6;
  for (const [c, n] of Object.entries(L.c)) {
    const pc = n / L.n, pb = (B.c[c] || 0) / B.n;
    if (pb <= 0 || n < 10 || pc < 0.25) continue;
    const lift = pc / pb;
    if (lift > bl) { bl = lift; best = c; }
  }
  return best ? { word: best, lift: bl, share: L.c[best] / L.n } : null;
}

const SAY = {
  "еда": "еда", "тень": "тень", "голод": "есть хочу", "боль": "больно", "ночь": "ночь", "ты": "ты", "родной": "родной",
  "зверь": "зверь", "хорошо": "хорошо", "страшно": "страшно", "устал": "устал", "Бог": "Бог", "дерево": "дерево",
  "камень": "камень", "огонь": "огонь", "дом": "дом", "вода": "вода", "малыш": "малыш", "держи": "держи", "люблю": "люблю",
};

export function translate(utt) {
  const words = [];
  let known = 0;
  for (const s of utt) {
    const m = meaning(s);
    const w = m ? SAY[m.word] || m.word : "…";
    if (m) known++;
    if (words[words.length - 1] !== w) words.push(w);
  }
  if (!known) return null;
  let t = words.join(" ").replace(/ …/g, "…").replace(/… /g, "… ");
  t = t[0].toUpperCase() + t.slice(1);
  return t + (words.some((w) => /тень|больно|страшно/.test(w)) ? "!" : ".");
}
export const sounds = (utt) => utt.map((s) => M.syl[s]).join("-");

// Словарь: все звуки и их вероятные значения
export function dictionary() {
  return M.syl.map((syl, i) => {
    const L = M.lang[i], m = meaning(i);
    return { syl, n: L ? L.n : 0, m };
  });
}

// Речь Вождя в чате → звуки, которые слышат люди.
// Если у людей уже есть звук с таким значением — Вождь «говорит на их языке».
// Остальные слова каждый раз звучат одинаково, и люди могут сами связать их со смыслом.
const STEM = (w) => w.toLowerCase().replace(/ё/g, "е").replace(/[^а-яa-z0-9]/g, "");
export function wordsToSounds(text) {
  const out = [];
  M.godWords = M.godWords || {};
  const byMeaning = {};
  M.syl.forEach((_, i) => { const m = meaning(i); if (m) byMeaning[STEM(SAY[m.word] || m.word)] = i; });
  for (const raw of text.split(/\s+/)) {
    const w = STEM(raw).slice(0, 24);
    if (!w) continue;
    let sym = byMeaning[w];
    if (sym === undefined) {
      if (M.godWords[w] === undefined) {
        let h = 0; for (const ch of w) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
        if (Object.keys(M.godWords).length < 300) M.godWords[w] = h % M.syl.length; else sym = h % M.syl.length;
      }
      if (sym === undefined) sym = M.godWords[w];
    }
    out.push(sym);
    if (out.length >= 8) break;
  }
  return out;
}
