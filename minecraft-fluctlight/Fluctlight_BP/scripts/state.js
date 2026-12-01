// Общее состояние мира душ и его сохранение
import { world } from "@minecraft/server";
import { qToStr, strToQ } from "./brain.js";

export const G = {
  S: null,              // состояние поселения/общества
  souls: new Map(),     // id души -> душа (все живые души общества)
  emb: new Map(),       // id сущности -> id души (воплощённые в мире)
  toRemove: [],         // сущности, чьи души умерли «за кадром»
  newborn: [],          // новорождённые души, которых можно воплотить
  jumping: false,
};

export function defaultS() {
  return {
    v: 2, founded: false, center: null,
    wood: 10, stone: 0, metal: 0, food: 20,
    year: 0, month: 0, phys: 0, speed: 1, sky: true, showThoughts: true,
    nextId: 1, births: 0, maxGen: 1,
    deaths: { age: 0, murder: 0, famine: 0, disease: 0, accident: 0, executed: 0, monster: 0, player: 0 },
    crimes: { theft: 0, assault: 0, murder: 0, caught: 0 }, heals: 0,
    sci: {}, built: {}, pending: [], nextBuild: null, bp: 0,
    cells: [], buildings: [], project: null, quarry: null,
    chronicle: [], records: {}, foundOres: [], flags: {},
    guardRatio: 0, violence: 0, actCount: [],
  };
}

export function chronicle(text, announce = false) {
  const S = G.S;
  S.chronicle.push({ y: Math.floor(S.year), t: text });
  if (S.chronicle.length > 120) S.chronicle.splice(0, S.chronicle.length - 120);
  if (announce && !G.jumping) world.sendMessage("§b[Летопись] §f" + text);
}

// ---- сохранение ----
export function loadAll() {
  let raw;
  try { raw = world.getDynamicProperty("fl:settlement"); } catch { }
  let old = null;
  try { old = raw ? JSON.parse(raw) : null; } catch { }
  const S = defaultS();
  if (old && old.v === 2) Object.assign(S, old);
  else if (old) {
    // переход со старой версии: сохраняем поселение, общество начинается заново
    for (const k of ["founded", "center", "wood", "stone", "food", "speed", "sky", "showThoughts", "cells", "buildings", "chronicle", "foundOres"]) if (old[k] !== undefined) S[k] = old[k];
    S.chronicle = (S.chronicle || []).map((c) => ({ y: 0, t: c.t }));
    S.project = null; S.quarry = null;
    for (const b of S.buildings) S.built[b.type] = (S.built[b.type] || 0) + 1;
  }
  for (const k of Object.keys(S.deaths)) S.deaths[k] = S.deaths[k] || 0;
  G.S = S;
  G.souls.clear();
  const n = S.soulChunks || 0;
  for (let i = 0; i < n; i++) {
    try {
      const arr = JSON.parse(world.getDynamicProperty("fl:souls:" + i) || "[]");
      for (const o of arr) { o.q = strToQ(o.q); G.souls.set(o.id, o); }
    } catch (e) { console.warn("fl: chunk " + i + " " + e); }
  }
}

export function saveS() {
  try { world.setDynamicProperty("fl:settlement", JSON.stringify(G.S)); } catch (e) { console.warn("fl save S: " + e); }
}

export function saveSouls() {
  const chunks = [];
  let cur = [], len = 2;
  for (const s of G.souls.values()) {
    const { mind, ...rest } = s;
    const str = JSON.stringify({ ...rest, q: qToStr(s.q) });
    if (len + str.length + 1 > 30000 && cur.length) { chunks.push("[" + cur.join(",") + "]"); cur = []; len = 2; }
    cur.push(str); len += str.length + 1;
  }
  if (cur.length) chunks.push("[" + cur.join(",") + "]");
  const before = G.S.soulChunks || 0;
  chunks.forEach((c, i) => { try { world.setDynamicProperty("fl:souls:" + i, c); } catch (e) { console.warn("fl save souls: " + e); } });
  for (let i = chunks.length; i < before; i++) try { world.setDynamicProperty("fl:souls:" + i, undefined); } catch { }
  G.S.soulChunks = chunks.length;
  saveS();
}
