// =====================================================================
//  Мир душ: законы природы. Копия участка Minecraft 64×24×64 блока,
//  в которой живут души. Изменения переносятся в настоящий мир.
// =====================================================================
export const W = 64, D = 64, H = 24;
export const T = { AIR: 0, GROUND: 1, STONE: 2, LOG: 3, LEAVES: 4, WATER: 5, SAND: 6, COAL: 7, IRON: 8, PLANKS: 9, COBBLE: 10, TORCH: 11, CROP: 12, BUSH: 13, SAPLING: 14, FIXED: 15, FARMLAND: 16, GRAVEL: 17 };
export const TN = ["воздух", "земля", "камень", "бревно", "листва", "вода", "песок", "уголь", "железо", "доски", "булыжник", "факел", "пшеница", "куст", "саженец", "?", "грядка", "гравий"];
export const DAY = 240;             // шагов в сутках (1 сутки = 1 год жизни души)
export const NIGHT_FROM = 150;

export const Z = {
  ready: false, cells: null, top: null, origin: null,
  crops: new Map(),    // idx -> стадия 0..7
  bushes: new Map(),   // idx -> таймер до созревания (0 = спелый)
  saplings: new Map(), // idx -> таймер
  torches: new Set(),
  dirty: new Set(),
  beasts: [], shades: [], nextCre: 1,
  step: 0, realNight: null,
};

export const I = (x, y, z) => (y * D + z) * W + x;
export const XYZ = (i) => [i % W, Math.floor(i / (W * D)), Math.floor(i / W) % D];
export const inside = (x, y, z) => x >= 0 && x < W && z >= 0 && z < D && y >= 0 && y < H;
export function get(x, y, z) {
  if (x < 0 || x >= W || z < 0 || z >= D) return T.FIXED; // край мира
  if (y < 0) return T.FIXED;
  if (y >= H) return T.AIR;
  return Z.cells[I(x, y, z)];
}
const PASS = new Set([T.AIR, T.WATER, T.TORCH, T.CROP, T.SAPLING, T.BUSH]);
export const solid = (t) => !PASS.has(t);
export const isNight = () => (Z.realNight !== null ? Z.realNight : (Z.step % DAY) >= NIGHT_FROM);

function recomputeTop(x, z) {
  let y = H - 1;
  while (y >= 0 && !solid(Z.cells[I(x, y, z)]) && Z.cells[I(x, y, z)] !== T.WATER) y--;
  Z.top[z * W + x] = y;
}
export function set(x, y, z, t, fromReal = false) {
  if (!inside(x, y, z)) return false;
  const i = I(x, y, z), old = Z.cells[i];
  if (old === t) return true;
  Z.cells[i] = t;
  if (old === T.CROP) Z.crops.delete(i);
  if (old === T.BUSH) Z.bushes.delete(i);
  if (old === T.SAPLING) Z.saplings.delete(i);
  if (old === T.TORCH) Z.torches.delete(i);
  if (t === T.CROP) Z.crops.set(i, 0);
  if (t === T.BUSH) Z.bushes.set(i, 0);
  if (t === T.SAPLING) Z.saplings.set(i, 300);
  if (t === T.TORCH) Z.torches.add(i);
  if (!fromReal) Z.dirty.add(i);
  recomputeTop(x, z);
  return true;
}
export const exposed = (x, y, z) => y > Z.top[z * W + x];
export function lit(x, y, z) {
  if (!isNight() && exposed(x, y, z)) return true;
  for (const i of Z.torches) {
    const [tx, ty, tz] = XYZ(i);
    if (Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(tz - z) <= 5) return true;
  }
  return false;
}
export function sheltered(x, y, z) {
  let roof = false;
  for (let dy = 2; dy <= 4; dy++) if (solid(get(x, y + dy, z))) { roof = true; break; }
  if (!roof) return false;
  let walls = 0;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (solid(get(x + dx, y, z + dz)) || solid(get(x + dx, y + 1, z + dz))) walls++;
  return walls >= 3;
}
export function standable(x, y, z) {
  return inside(x, y, z) && !solid(get(x, y, z)) && !solid(get(x, y + 1, z)) && solid(get(x, y - 1, z)) && get(x, y, z) !== T.WATER;
}
export function surfaceY(x, z) { return Z.top[z * W + x] + 1; }

// ---------------------------------------------------------------------
//  Связь с настоящим Minecraft
// ---------------------------------------------------------------------
export function fromReal(id) {
  if (!id) return T.FIXED;
  const n = id.replace("minecraft:", "");
  if (n === "air" || n === "cave_air" || n === "void_air" || n === "light_block") return T.AIR;
  if (n === "water" || n === "flowing_water") return T.WATER;
  if (n === "sweet_berry_bush") return T.BUSH;
  if (n === "wheat") return T.CROP;
  if (n.endsWith("sapling")) return T.SAPLING;
  if (n === "torch") return T.TORCH;
  if (n === "farmland") return T.FARMLAND;
  if (/^(grass_block|dirt|coarse_dirt|podzol|mycelium|rooted_dirt|mud|clay|moss_block|snow|dirt_with_roots|grass_path)$/.test(n)) return T.GROUND;
  if (/^(stone|andesite|diorite|granite|deepslate|tuff|calcite|sandstone|red_sandstone|dripstone_block|smooth_basalt)$/.test(n)) return T.STONE;
  if (/(^cobblestone|mossy_cobblestone|cobbled_deepslate)$/.test(n)) return T.COBBLE;
  if (/coal_ore$/.test(n)) return T.COAL;
  if (/(iron_ore|copper_ore)$/.test(n)) return T.IRON;
  if (/(_log|_stem|_wood)$/.test(n) && !n.startsWith("stripped")) return T.LOG;
  if (/leaves$/.test(n)) return T.LEAVES;
  if (n === "sand" || n === "red_sand") return T.SAND;
  if (n === "gravel") return T.GRAVEL;
  if (/_planks$/.test(n)) return T.PLANKS;
  // трава, цветы и прочая мелочь — проходимы
  if (/(short_grass|tall_grass|fern|flower|poppy|dandelion|tulip|orchid|allium|bluet|daisy|cornflower|lily_of|rose_bush|peony|lilac|sunflower|dead_bush|vine|snow_layer|pink_petals|leaf_litter|bush|seagrass|kelp|carpet)/.test(n) && !n.endsWith("_block")) return T.AIR;
  return T.FIXED;
}
export const TO_REAL = {
  [T.AIR]: "minecraft:air", [T.GROUND]: "minecraft:dirt", [T.STONE]: "minecraft:stone", [T.LOG]: "minecraft:oak_log",
  [T.LEAVES]: "minecraft:oak_leaves", [T.WATER]: "minecraft:water", [T.SAND]: "minecraft:sand", [T.COAL]: "minecraft:coal_ore",
  [T.IRON]: "minecraft:iron_ore", [T.PLANKS]: "minecraft:oak_planks", [T.COBBLE]: "minecraft:cobblestone", [T.TORCH]: "minecraft:torch",
  [T.CROP]: "minecraft:wheat", [T.BUSH]: "minecraft:sweet_berry_bush", [T.SAPLING]: "minecraft:oak_sapling",
  [T.FARMLAND]: "minecraft:farmland", [T.GRAVEL]: "minecraft:gravel",
};

// ---------------------------------------------------------------------
//  Природа: рост растений, звери, тьма
// ---------------------------------------------------------------------
export function growTree(x, y, z) {
  for (let dy = 0; dy < 5; dy++) if (solid(get(x, y + dy, z)) && dy > 0) return false;
  for (let dy = 0; dy < 4; dy++) set(x, y + dy, z, T.LOG);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) for (let dy = 2; dy <= 4; dy++) {
    if (Math.abs(dx) + Math.abs(dz) > (dy === 4 ? 1 : 3)) continue;
    if (dx === 0 && dz === 0 && dy < 4) continue;
    if (get(x + dx, y + dy, z + dz) === T.AIR) set(x + dx, y + dy, z + dz, T.LEAVES);
  }
  return true;
}

function randomSurface() {
  for (let t = 0; t < 20; t++) {
    const x = Math.floor(Math.random() * W), z = Math.floor(Math.random() * D);
    const y = surfaceY(x, z);
    if (y > 0 && y < H - 1 && get(x, y - 1, z) === T.GROUND && get(x, y, z) === T.AIR) return [x, y, z];
  }
  return null;
}

export function natureStep(souls) {
  Z.step++;
  const night = isNight();
  // растения
  if (Z.step % 5 === 0) {
    for (const [i, st] of Z.crops) {
      if (st >= 7) continue;
      const [x, y, z] = XYZ(i);
      if (Math.random() < 0.18 && (lit(x, y, z) || !night)) { Z.crops.set(i, st + 1); Z.dirty.add(i); }
    }
    for (const [i, t] of Z.bushes) if (t > 0) { Z.bushes.set(i, Math.max(0, t - 5)); if (t - 5 <= 0) Z.dirty.add(i); }
    for (const [i, t] of Z.saplings) {
      if (t > 5) { Z.saplings.set(i, t - 5); continue; }
      const [x, y, z] = XYZ(i);
      Z.saplings.delete(i);
      Z.cells[i] = T.AIR;
      if (!growTree(x, y, z)) set(x, y, z, T.SAPLING);
    }
    // дикие кусты медленно появляются сами
    if (Z.bushes.size < 110 && Math.random() < 0.25) { const p = randomSurface(); if (p) { set(p[0], p[1], p[2], T.BUSH); Z.bushes.set(I(...p), 60); } }
    if (Math.random() < 0.01) { const p = randomSurface(); if (p) set(p[0], p[1], p[2], T.SAPLING); }
  }
  // звери
  if (Z.beasts.length < 8 && !night && Math.random() < 0.01) {
    const p = randomSurface();
    if (p) Z.beasts.push({ id: Z.nextCre++, x: p[0], y: p[1], z: p[2], hp: 6, dir: 0 });
  }
  for (const b of Z.beasts) {
    if (Z.step % 3) continue;
    const near = souls.find((s) => s.age >= 1 && Math.abs(s.x - b.x) + Math.abs(s.z - b.z) <= 3);
    let dx, dz;
    if (near) { dx = Math.sign(b.x - near.x); dz = Math.sign(b.z - near.z); if (Math.random() < 0.5) dx = 0; else dz = 0; }
    else { const d = [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]][Math.floor(Math.random() * 5)]; dx = d[0]; dz = d[1]; }
    creatureMove(b, dx, dz);
  }
  // тьма порождает тени
  const maxSh = 2 + Math.floor(souls.length / 6);
  if (night && Z.shades.length < maxSh && Math.random() < 0.05) {
    const p = randomSurface() || (() => { const x = Math.floor(Math.random() * W), z = Math.floor(Math.random() * D); return [x, surfaceY(x, z), z]; })();
    if (p && !lit(p[0], p[1], p[2]) && !souls.some((s) => Math.abs(s.x - p[0]) + Math.abs(s.z - p[2]) < 8)) Z.shades.push({ id: Z.nextCre++, x: p[0], y: p[1], z: p[2], hp: 10, dir: 0 });
  }
  for (const sh of Z.shades) {
    if (!night && exposed(sh.x, sh.y + 1, sh.z)) sh.hp -= 1; // свет солнца сжигает тени
    if (lit(sh.x, sh.y, sh.z) && Z.torches.size && Math.random() < 0.3) sh.hp -= 1;
    if (Z.step % 2) continue;
    let tgt = null, bd = 11;
    for (const s of souls) { const d = Math.abs(s.x - sh.x) + Math.abs(s.z - sh.z) + Math.abs(s.y - sh.y); if (d < bd) { bd = d; tgt = s; } }
    if (!tgt) { const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)]; creatureMove(sh, d[0], d[1]); continue; }
    if (bd <= 1) { tgt.hurt(2, null, "shade"); continue; }
    const dx = Math.sign(tgt.x - sh.x), dz = Math.sign(tgt.z - sh.z);
    if (!creatureMove(sh, dx, 0)) creatureMove(sh, 0, dz);
  }
  Z.shades = Z.shades.filter((s) => s.hp > 0);
  Z.beasts = Z.beasts.filter((s) => s.hp > 0);
}

function creatureMove(c, dx, dz) {
  if (!dx && !dz) return false;
  c.dir = dx > 0 ? 1 : dx < 0 ? 3 : dz > 0 ? 2 : 0;
  const nx = c.x + dx, nz = c.z + dz;
  for (const dy of [0, 1, -1, -2]) {
    const ny = c.y + dy;
    if (standable(nx, ny, nz) || (inside(nx, ny, nz) && get(nx, ny, nz) === T.WATER && !solid(get(nx, ny + 1, nz)))) { c.x = nx; c.y = ny; c.z = nz; return true; }
  }
  return false;
}

// ---------------------------------------------------------------------
//  Скрытые системные команды — тайные законы мира.
//  Души о них ничего не знают. Последовательности случайны в каждом мире.
// ---------------------------------------------------------------------
export const CMD_DEFS = [
  { id: "light", len: 5, name: "Свет", d: "в воздухе вспыхивает огонь" },
  { id: "heal", len: 5, name: "Исцеление", d: "раны говорящего затягиваются" },
  { id: "bloom", len: 6, name: "Рост", d: "из земли вырастает куст с ягодами" },
  { id: "smite", len: 6, name: "Удар", d: "существо перед говорящим получает урон" },
  { id: "stone", len: 6, name: "Твердь", d: "из воздуха возникает камень" },
  { id: "call", len: 7, name: "Зов", d: "голос души слышит Наблюдатель" },
  { id: "world", len: 8, name: "Взлом мира", d: "душа меняет сам мир снаружи: погоду и время" },
];
export function makeCommands() {
  return CMD_DEFS.map((c) => ({ id: c.id, seq: Array.from({ length: c.len }, () => Math.floor(Math.random() * 8)), found: false }));
}
const SYLL = ["ра", "ки", "со", "ну", "тэ", "ми", "ло", "ва", "зу", "фи", "ка", "де", "йо", "ша", "па", "ин"];
export function makeSyllables() {
  const pool = [...SYLL];
  const out = [];
  for (let i = 0; i < 8; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

// ---------------------------------------------------------------------
//  Сжатие карты для сохранения (RLE)
// ---------------------------------------------------------------------
const AL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function packCells(c) {
  let s = "", i = 0;
  while (i < c.length) {
    const t = c[i]; let n = 1;
    while (i + n < c.length && c[i + n] === t && n < 262143) n++;
    s += AL[t] + AL[n >> 12] + AL[(n >> 6) & 63] + AL[n & 63];
    i += n;
  }
  return s;
}
export function unpackCells(s) {
  const c = new Uint8Array(W * H * D);
  let p = 0;
  for (let i = 0; i + 3 < s.length; i += 4) {
    const t = AL.indexOf(s[i]), n = (AL.indexOf(s[i + 1]) << 12) | (AL.indexOf(s[i + 2]) << 6) | AL.indexOf(s[i + 3]);
    c.fill(t, p, p + n); p += n;
  }
  return c;
}
export function rebuildTop() {
  Z.top = new Int16Array(W * D);
  for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) recomputeTop(x, z);
}
