// Ход времени: один шаг всего мира. Одинаков в живом режиме и в прыжке.
import { Z, DAY, YEAR, natureStep } from "./grid.js";
import { M, Soul, soulStep, births, deaths, chronicle, hooks } from "./soul.js";
import { W, D, surfaceY, standable } from "./grid.js";

// Генезис: пока род людей не укоренился, мир сам порождает новые случайные души.
export const GENESIS_MIN = 10, GENESIS_YEARS = 10;
// Генезис действует только в самом начале истории мира
export function genesis(center) {
  if (M.flags.noGenesis || M.souls.size >= GENESIS_MIN || Z.step % 60) return null;
  if (M.flags.founders) return null; // мир основан Вождём — люди продолжают род сами, новых из ничего не бывает
  // «начало» длится 10 лет — и дольше, пока род не укоренился (меньше 5 рождённых детей)
  // если человечество угасло полностью — мир спустя время начинает заново
  if (M.souls.size === 0 && M.births >= 5 && !M.flags.noGenesis) {
    if (!M.flags.emptySince) { M.flags.emptySince = M.year; chronicle("Человечество угасло. Мир опустел.", true); }
    if (M.year - M.flags.emptySince < 5) return null;
    M.flags.genesisFrom = M.year; M.flags.birthsAtGenesis = M.births; M.flags.emptySince = 0;
    M.flags.era = (M.flags.era || 1) + 1;
    chronicle(`Спустя годы мир породил новых людей. Начинается ${M.flags.era}-я эпоха человечества.`, true);
  }
  if (M.year - (M.flags.genesisFrom || 0) > GENESIS_YEARS && M.births - (M.flags.birthsAtGenesis || 0) >= 5) return null;
  for (let t = 0; t < 30; t++) {
    const x = Math.max(1, Math.min(W - 2, center.x + Math.floor(Math.random() * 21) - 10));
    const z = Math.max(1, Math.min(D - 2, center.z + Math.floor(Math.random() * 21) - 10));
    const y = surfaceY(x, z);
    if (!standable(x, y, z)) continue;
    // мир порождает людей парами, рядом друг с другом
    const s = Soul.create({ x, y, z, age: 14 + Math.random() * 6 });
    s.hunger = 0.2;
    let x2 = x + 1;
    if (!standable(x2, y, z)) x2 = x - 1;
    if (standable(x2, y, z)) {
      const p = Soul.create({ x: x2, y, z, age: 14 + Math.random() * 6 });
      p.hunger = 0.2; p.dir = x2 > x ? 3 : 1; s.dir = x2 > x ? 1 : 3;
      p.ge.sex = 1 - s.ge.sex; // мужчина и женщина
    }
    M.genesis = (M.genesis || 0) + 1;
    if (M.genesis === 1) chronicle("Мир породил первых людей.", true);
    return s;
  }
  return null;
}

// focus — души рядом с Наблюдателем: думают каждый шаг. Остальные (в живом режиме) — через шаг.
export function worldStep(focus = null) {
  const souls = [...M.souls.values()];
  for (let i = souls.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [souls[i], souls[j]] = [souls[j], souls[i]]; }
  natureStep(souls);
  M.year = Z.step / YEAR;
  for (const s of souls) if (s.hp > 0) soulStep(s, souls, M.souls, focus ? !focus.has(s.id) : false);
  births(souls, M.souls);
  if (hooks.wanderers) hooks.wanderers();
  genesis({ x: W >> 1, z: D >> 1 });
  const dead = deaths([...M.souls.values()], M.souls);
  if (Z.step % YEAR === 0) {
    const dsum = Object.values(M.deaths).reduce((a, b) => a + b, 0);
    M.hist.push({ y: Math.floor(M.year), p: M.souls.size, b: M.births, d: dsum, m: M.deaths.murder || 0, f: Object.keys(M.firsts).length, c: M.cmds.filter((c) => c.found).length });
    if (M.hist.length > 2000) M.hist.splice(0, M.hist.length - 2000);
  }
  return dead;
}
