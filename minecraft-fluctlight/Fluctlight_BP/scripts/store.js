// =====================================================================
//  Сохранение мира душ и перенос разумов.
//  Формат версионирован (v3), чтобы будущие версии аддона читали старые разумы.
// =====================================================================
import { world } from "@minecraft/server";
import * as NN from "./nn.js";
import { Z, W, H, D, packCells, unpackCells, rebuildTop } from "./grid.js";
import { M, Soul } from "./soul.js";

export const FORMAT = 3;
export const UI = { speed: 1, sky: true, showThoughts: true };

// ---- одна душа <-> обычный объект ----
function packGenes(g) { const { iw, ...rest } = g; return { ...rest, iw: NN.packW(iw) }; }
function unpackGenes(g) { return { ...g, iw: NN.unpackW(g.iw) }; }
export function soulToData(s) {
  const o = {};
  for (const k of ["id", "name", "gen", "age", "x", "y", "z", "dir", "hp", "hunger", "fatigue", "breath", "inv", "sel", "par", "parNames", "kids", "kin", "mem", "th", "said", "stats", "known", "mood", "lastBirth", "born"]) o[k] = s[k];
  o.ge = packGenes(s.ge);
  o.w = NN.packW(s.brain.w);
  o.act = Array.from(s.act, (v) => Math.round(v * 1000) / 1000);
  if (s.preg) o.preg = { ...s.preg, ge: packGenes(s.preg.ge) };
  return o;
}
export function soulFromData(o, { newId = false } = {}) {
  const s = new Soul({
    ...o,
    ge: unpackGenes(o.ge),
    brain: { w: NN.unpackW(o.w), ctx: new Float32Array(NN.NH) },
    act: Float32Array.from(o.act || new Array(NN.NM).fill(0)),
    preg: o.preg ? { ...o.preg, ge: unpackGenes(o.preg.ge) } : null,
    visit: [], pain: 0, rAcc: 0, lastR: 0, mate: null, brk: null, tr: null, lastA: 12, heard: -1, heardAge: 99,
  });
  s.stats = Object.assign({ kills: 0, beasts: 0, shades: 0, gifts: 0, got: 0, crafts: 0, placed: 0, broken: 0, cmds: 0, kids: 0, ate: 0 }, o.stats || {});
  if (newId || M.souls.has(s.id)) s.id = M.nextId++;
  M.nextId = Math.max(M.nextId, s.id + 1);
  return s;
}

// ---- код разума для переноса между мирами ----
export function exportCode(s) { return "FL3:" + JSON.stringify(soulToData(s)); }
export function importCode(code) {
  const t = code.trim();
  if (!t.startsWith("FL3:")) throw new Error("Это не код разума (должен начинаться с FL3:)");
  return soulFromData(JSON.parse(t.slice(4)), { newId: true });
}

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

let lastCounts = { grid: 0, souls: 0 };
export function saveAll() {
  if (!Z.ready) return;
  try {
    const grid = packCells(Z.cells);
    const souls = JSON.stringify([...M.souls.values()].map(soulToData));
    const aux = JSON.stringify({
      crops: [...Z.crops], bushes: [...Z.bushes], saplings: [...Z.saplings], dirty: [...Z.dirty].slice(0, 20000),
      beasts: Z.beasts, shades: Z.shades, nextCre: Z.nextCre, step: Z.step,
    });
    lastCounts.grid = putChunks("fl3:grid:", grid, lastCounts.grid);
    lastCounts.souls = putChunks("fl3:souls:", souls, lastCounts.souls);
    const auxN = putChunks("fl3:aux:", aux, lastCounts.aux);
    lastCounts.aux = auxN;
    const meta = {
      format: FORMAT, origin: Z.origin, ui: UI, counts: lastCounts,
      M: { nextId: M.nextId, births: M.births, maxGen: M.maxGen, deaths: M.deaths, chronicle: M.chronicle, firsts: M.firsts, cmds: M.cmds, syl: M.syl, lang: M.lang, flags: M.flags },
    };
    world.setDynamicProperty("fl3:meta", JSON.stringify(meta));
  } catch (e) { console.warn("fl3 save: " + e); }
}

export function loadAll() {
  let meta;
  try { meta = JSON.parse(world.getDynamicProperty("fl3:meta") || "null"); } catch { meta = null; }
  if (!meta) return false;
  if (meta.format > FORMAT) console.warn("fl3: данные из более новой версии аддона");
  Object.assign(UI, meta.ui || {});
  lastCounts = meta.counts || lastCounts;
  Object.assign(M, meta.M);
  Z.origin = meta.origin;
  Z.cells = unpackCells(getChunks("fl3:grid:", lastCounts.grid));
  rebuildTop();
  const aux = JSON.parse(getChunks("fl3:aux:", lastCounts.aux || 1) || "{}");
  Z.crops = new Map(aux.crops || []); Z.bushes = new Map(aux.bushes || []); Z.saplings = new Map(aux.saplings || []);
  Z.dirty = new Set(aux.dirty || []); Z.beasts = aux.beasts || []; Z.shades = aux.shades || [];
  Z.nextCre = aux.nextCre || 1; Z.step = aux.step || 0;
  Z.torches = new Set();
  for (let i = 0; i < Z.cells.length; i++) if (Z.cells[i] === 11) Z.torches.add(i);
  M.souls.clear();
  for (const o of JSON.parse(getChunks("fl3:souls:", lastCounts.souls) || "[]")) { const s = soulFromData(o); M.souls.set(s.id, s); }
  Z.ready = true;
  return true;
}
