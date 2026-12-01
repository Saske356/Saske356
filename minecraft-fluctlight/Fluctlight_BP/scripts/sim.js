// Ход времени: один шаг всего мира. Одинаков в живом режиме и в прыжке.
import { Z, DAY, natureStep } from "./grid.js";
import { M, Soul, soulStep, births, deaths, chronicle } from "./soul.js";
import { W, D, surfaceY, standable } from "./grid.js";

// Генезис: пока род людей не укоренился, мир сам порождает новые случайные души.
export const GENESIS_MIN = 10;
export function genesis(center) {
  if (M.flags.noGenesis || M.souls.size >= GENESIS_MIN || Z.step % 60) return null;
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
    if (standable(x2, y, z)) { const p = Soul.create({ x: x2, y, z, age: 14 + Math.random() * 6 }); p.hunger = 0.2; p.dir = 3; s.dir = 1; }
    M.genesis = (M.genesis || 0) + 1;
    if (M.genesis === 1) chronicle("Мир породил первых людей.", true);
    return s;
  }
  return null;
}

export function worldStep() {
  const souls = [...M.souls.values()];
  for (let i = souls.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [souls[i], souls[j]] = [souls[j], souls[i]]; }
  natureStep(souls);
  M.year = Z.step / DAY;
  for (const s of souls) if (s.hp > 0) soulStep(s, souls, M.souls);
  births(souls, M.souls);
  genesis({ x: W >> 1, z: D >> 1 });
  return deaths([...M.souls.values()], M.souls);
}
