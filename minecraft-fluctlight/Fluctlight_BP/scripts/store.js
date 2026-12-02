// =====================================================================
//  Сохранение мира душ и перенос разумов.
//  Формат версионирован: v4 читает миры и разумы v3 (мозг «дорастает»).
// =====================================================================
import { world } from "@minecraft/server";
import * as NN from "./nn.js";
import { Z, W, D, H, setSize, packCells, unpackCells, rebuildTop, T, BUILT, YEAR, isLight } from "./grid.js";
import { M, Soul, archive, GOD_ID } from "./soul.js";

export const FORMAT = 4;
export const UI = { speed: 1, sky: true, showThoughts: false, chatSpeech: true };

// старое чувство (v3) -> новое (v4): звуки 0..7 на месте, «что говорил сам» сдвинулось
const SENS_V3 = (i) => (i === 56 ? 64 : i === 57 ? 65 : i);

// ---- одна душа <-> обычный объект ----
function packGenes(g) { const { iw, ...rest } = g; return { ...rest, iw: NN.packW(iw) }; }
function unpackGenes(g, v) {
  const iw = v < 4 ? NN.unpackW(g.iw, NN.DIMS_V3, SENS_V3) : NN.unpackW(g.iw);
  const out = { ...g, iw };
  if (out.sex === undefined) out.sex = Math.random() < 0.5 ? 0 : 1;
  if (out.skin === undefined) out.skin = Math.floor(Math.random() * 4);
  if (out.hair === undefined) out.hair = Math.floor(Math.random() * 6);
  if (out.mag === undefined) out.mag = Math.random();
  return out;
}
export function soulToData(s) {
  const o = { v: FORMAT };
  for (const k of ["id", "name", "gen", "age", "x", "y", "z", "dir", "hp", "hunger", "fatigue", "breath", "inv", "sel", "par", "parNames", "kids", "kin", "mem", "th", "said", "stats", "known", "mood", "lastBirth", "born", "mana", "books", "royal", "spouse", "bond", "widow", "home", "homeQ", "house", "site", "withParents", "lackY", "design", "bestDesign", "bestQ", "rel", "favF", "contra", "wife", "stranger", "knowsAffair", "jealousOf", "giftHist", "bastard", "suspect", "affairN", "godLover"]) o[k] = s[k];
  o.ge = packGenes(s.ge);
  o.w = NN.packW(s.brain.w);
  o.act = Array.from(s.act, (v) => Math.round(v * 1000) / 1000);
  if (s.preg) o.preg = { ...s.preg, ge: packGenes(s.preg.ge), twin: s.preg.twin ? packGenes(s.preg.twin) : null };
  for (const k of ["presumed", "hold", "order", "wantChild"]) if (s[k] != null) o[k] = s[k];
  return o;
}
export function soulFromData(o, { newId = false } = {}) {
  const v = o.v || 3;
  const act = new Float32Array(NN.NM);
  (o.act || []).forEach((x, i) => { if (i < NN.NM) act[i] = x; });
  const s = new Soul({
    ...o,
    ge: unpackGenes(o.ge, v),
    brain: { w: v < 4 ? NN.unpackW(o.w, NN.DIMS_V3, SENS_V3) : NN.unpackW(o.w), ctx: new Float32Array(NN.NH) },
    act,
    preg: o.preg ? { ...o.preg, ge: unpackGenes(o.preg.ge, v), twin: o.preg.twin ? unpackGenes(o.preg.twin, v) : null } : null,
    visit: [], pain: 0, rAcc: 0, lastR: 0, mate: null, brk: null, tr: null, lastA: 12, heard: -1, heardAge: 99,
    mana: o.mana ?? 0, shield: 0, books: o.books || [], utt: [], readQ: [],
    said: (o.said || []).filter((x) => x < 16),
  });
  s.stats = Object.assign({ kills: 0, beasts: 0, shades: 0, gifts: 0, got: 0, crafts: 0, placed: 0, broken: 0, cmds: 0, kids: 0, ate: 0 }, o.stats || {});
  const oldId = s.id;
  if (newId || M.souls.has(s.id)) s.id = M.nextId++;
  if (newId) {
    // вернувшаяся жена Вождя (кристалл, банк, код) остаётся его женой под новым номером
    if (o.wife && M.god && M.god.spouse === oldId && !M.souls.has(oldId)) { M.god.spouse = s.id; s.wife = true; s.spouse = GOD_ID; }
    else if (o.wife) { s.wife = false; if (s.spouse === GOD_ID) s.spouse = null; }
  }
  M.nextId = Math.max(M.nextId, s.id + 1);
  return s;
}

// ---- код разума для переноса между мирами ----
export function exportCode(s) { return "FL4:" + JSON.stringify(soulToData(s)); }
export function importCode(code) {
  const t = code.trim().replace(/\s+/g, "");
  if (!/^FL[34]:/.test(t)) throw new Error("Это не код разума (должен начинаться с FL4: или FL3:)");
  const o = JSON.parse(t.slice(4));
  if (t.startsWith("FL3:")) o.v = 3;
  return soulFromData(o, { newId: true });
}

// ---- Банк душ: разумы, вынутые из мира, хранятся в самом мире ----
export function bankList() { try { return JSON.parse(getChunks("fl4:bank:", world.getDynamicProperty("fl4:bankN") || 0) || "[]"); } catch { return []; } }
export function bankSave(list) { const n = putChunks("fl4:bank:", JSON.stringify(list), world.getDynamicProperty("fl4:bankN") || 0); world.setDynamicProperty("fl4:bankN", n); }
export function bankPut(s) { const l = bankList(); l.push({ name: s.name, age: Math.floor(s.age), gen: s.gen, y: Math.floor(M.year), data: soulToData(s) }); bankSave(l); }

// ---- весь мир ----
function putChunks(prefix, str, prevCount) {
  const n = Math.ceil(str.length / 30000);
  for (let i = 0; i < n; i++) world.setDynamicProperty(prefix + i, str.slice(i * 30000, (i + 1) * 30000));
  for (let i = n; i < (prevCount || 0); i++) world.setDynamicProperty(prefix + i, undefined);
  return n;
}
function getChunks(prefix, n) {
  let s = "";
  for (let i = 0; i < n; i++) s += world.getDynamicProperty(prefix + i) || "";
  return s;
}

let counts = { grid: 0, souls: 0, aux: 0, people: 0, meta: 0 };
export function saveAll() {
  if (!Z.ready) return;
  try {
    counts.grid = putChunks("fl3:grid:", packCells(Z.cells), counts.grid);
    counts.souls = putChunks("fl3:souls:", JSON.stringify([...M.souls.values()].map(soulToData)), counts.souls);
    counts.aux = putChunks("fl3:aux:", JSON.stringify({
      crops: [...Z.crops], bushes: [...Z.bushes], saplings: [...Z.saplings], texts: [...Z.texts], dirty: [...Z.dirty].slice(0, 20000),
      beasts: Z.beasts, shades: Z.shades, nextCre: Z.nextCre, step: Z.step, prot: [...Z.prot].slice(0, 60000),
    }), counts.aux);
    counts.people = putChunks("fl4:people:", JSON.stringify({ people: M.people, hist: M.hist, trade: M.trade }), counts.people);
    const Mp = { god: M.god ? { ...M.god, ge: packGenes(M.god.ge) } : null, godWords: M.godWords, marriages: M.marriages, affairs: M.affairs, nextId: M.nextId, births: M.births, maxGen: M.maxGen, deaths: M.deaths, chronicle: M.chronicle, firsts: M.firsts, cmds: M.cmds, syl: M.syl, lang: M.lang, langBase: M.langBase, flags: M.flags };
    counts.meta = putChunks("fl4:meta:", JSON.stringify(Mp), counts.meta);
    const meta = { format: FORMAT, origin: Z.origin, size: [W, D], ui: UI, counts };
    world.setDynamicProperty("fl3:meta", JSON.stringify(meta));
  } catch (e) { console.warn("fl save: " + e); }
}

export function loadAll() {
  let meta;
  try { meta = JSON.parse(world.getDynamicProperty("fl3:meta") || "null"); } catch { meta = null; }
  if (!meta) return false;
  const v = meta.format || 3;
  Object.assign(UI, meta.ui || {});
  if (v < 4) { UI.showThoughts = false; UI.chatSpeech = true; }
  counts = Object.assign({ grid: 0, souls: 0, aux: 0, people: 0, meta: 0 }, meta.counts || {});
  let Mp = meta.M;
  if (counts.meta) { try { Mp = JSON.parse(getChunks("fl4:meta:", counts.meta)); } catch { Mp = meta.M; } }
  Object.assign(M, Mp || {});
  if (M.god && M.god.ge) M.god.ge = unpackGenes(M.god.ge, 4);
  if (v < 4) {
    // v3: 8 звуков, тайные слова из 8 символов — переносим как есть, новые искусства добавляем
    M.lang = []; M.langBase = { n: 0, c: {} };
    M.upgradeSyllables = true;
  }
  const [w, d] = meta.size || [64, 64];
  setSize(w, d);
  Z.origin = meta.origin;
  Z.cells = unpackCells(getChunks("fl3:grid:", counts.grid));
  rebuildTop();
  const aux = JSON.parse(getChunks("fl3:aux:", counts.aux || 1) || "{}");
  Z.crops = new Map(aux.crops || []); Z.bushes = new Map(aux.bushes || []); Z.saplings = new Map(aux.saplings || []);
  Z.texts = new Map(aux.texts || []);
  Z.dirty = new Set(aux.dirty || []); Z.beasts = (aux.beasts || []).map((b) => ({ kind: 0, ...b })); Z.shades = aux.shades || [];
  Z.nextCre = aux.nextCre || 1; Z.step = aux.step || 0; M.year = Z.step / YEAR;
  Z.prot = new Set(aux.prot || []);
  if (!aux.prot) { // мир из старой версии: всё построенное руками — под защитой
    for (let i = 0; i < Z.cells.length; i++) if (BUILT.has(Z.cells[i])) { const x = i % w, y = Math.floor(i / (w * d)), z = Math.floor(i / w) % d; Z.prot.add(`${Z.origin.x + x},${Z.origin.y + y},${Z.origin.z + z}`); }
  }
  Z.torches = new Set();
  for (let i = 0; i < Z.cells.length; i++) if (isLight(Z.cells[i])) Z.torches.add(i);
  try { const pp = JSON.parse(getChunks("fl4:people:", counts.people) || "{}"); M.people = pp.people || {}; M.hist = pp.hist || []; M.trade = pp.trade || {}; } catch { }
  M.souls.clear();
  for (const o of JSON.parse(getChunks("fl3:souls:", counts.souls) || "[]")) {
    if (!o.v) o.v = v;
    const s = soulFromData(o);
    M.souls.set(s.id, s);
    archive(s);
  }
  Z.ready = true;
  void H;
  return true;
}
