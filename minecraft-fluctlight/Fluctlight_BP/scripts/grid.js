// =====================================================================
//  Мир душ: законы природы. Копия участка Minecraft (растёт вместе с
//  населением), в которой живут души. Изменения переносятся в настоящий мир.
// =====================================================================
export let W = 64, D = 64;
export const H = 24;
export function setSize(w, d) { W = w; D = d; }
export const T = {
  AIR: 0, GROUND: 1, STONE: 2, LOG: 3, LEAVES: 4, WATER: 5, SAND: 6, COAL: 7, IRON: 8, PLANKS: 9, COBBLE: 10, TORCH: 11,
  CROP: 12, BUSH: 13, SAPLING: 14, FIXED: 15, FARMLAND: 16, GRAVEL: 17, FURNACE: 18, GLASS: 19, DOOR: 20, BED: 21, LECTERN: 22,
  FIRE: 23, LAVA: 24, FENCE: 25,
};
export const TN = ["воздух", "земля", "камень", "бревно", "листва", "вода", "песок", "уголь", "железо", "доски", "булыжник", "факел", "пшеница", "куст", "саженец", "?", "грядка", "гравий", "печь", "стекло", "дверь", "лежанка", "книга на подставке", "огонь", "лава", "забор"];
export const DAY = 240;             // шагов в сутках мира людей (смена дня и ночи в прыжке)
export const YEAR = 2400;           // шагов в году жизни: при ×1 год = одни сутки Minecraft (20 минут)
export const NIGHT_FROM = 150;

export const Z = {
  ready: false, cells: null, top: null, origin: null,
  crops: new Map(), bushes: new Map(), saplings: new Map(), torches: new Set(), texts: new Map(), fires: new Map(),
  houses: new Set(), // мировые координаты клеток домов, построенных по замыслу: их не ломают
  look: new Map(), // как выглядит в настоящем мире то, что построили души: мировые координаты -> {k:'door'|'bed', half/head, f} (дверь из двух блоков, кровать из двух)
  placed: new Map(), // что построили души: мировые координаты -> тип (для оценки домов; переживает расширение карты)
  prot: new Set(), // постройки Вождя: «x,y,z» в мире — люди их не ломают
  dirty: new Set(), beasts: [], shades: [], gods: [], mobs: [], prey: [], nextCre: 1, step: 0, realNight: null,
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
const PASS = new Set([T.AIR, T.WATER, T.TORCH, T.CROP, T.SAPLING, T.BUSH, T.DOOR, T.FIRE, T.LAVA]);
const LIGHT = new Set([T.TORCH, T.FIRE, T.LAVA]);
const BURNS = new Set([T.LOG, T.LEAVES, T.PLANKS, T.DOOR, T.BED, T.SAPLING, T.BUSH, T.CROP]);
export const solid = (t) => !PASS.has(t);
export const solidFor = (t) => t === T.DOOR || solid(t); // для зверей и теней дверь закрыта
export const isNight = () => (Z.realNight !== null ? Z.realNight : (Z.step % DAY) >= NIGHT_FROM);

function recomputeTop(x, z) {
  let y = H - 1;
  while (y >= 0 && !solid(Z.cells[I(x, y, z)]) && Z.cells[I(x, y, z)] !== T.WATER && Z.cells[I(x, y, z)] !== T.DOOR) y--;
  Z.top[z * W + x] = y;
}
export function set(x, y, z, t, fromRealWorld = false) {
  if (!inside(x, y, z)) return false;
  const i = I(x, y, z), old = Z.cells[i];
  if (old === t) return true;
  Z.cells[i] = t;
  if (old === T.CROP) Z.crops.delete(i);
  if (old === T.BUSH) Z.bushes.delete(i);
  if (old === T.SAPLING) Z.saplings.delete(i);
  if (LIGHT.has(old)) Z.torches.delete(i);
  if (old === T.FIRE) Z.fires.delete(i);
  if (old === T.LECTERN) Z.texts.delete(i);
  if (t === T.CROP) Z.crops.set(i, 0);
  if (t === T.BUSH) Z.bushes.set(i, 0);
  if (t === T.SAPLING) Z.saplings.set(i, 300);
  if (LIGHT.has(t)) Z.torches.add(i);
  if (t === T.FIRE) Z.fires.set(i, 25 + Math.floor(Math.random() * 25));
  if (!fromRealWorld) Z.dirty.add(i);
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
export function nearType(x, y, z, type, r) {
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy <= 1; dy++)
    if (get(x + dx, y + dy, z + dz) === type) return true;
  return false;
}
export function sheltered(x, y, z) {
  let roof = false;
  for (let dy = 2; dy <= 4; dy++) if (solid(get(x, y + dy, z))) { roof = true; break; }
  if (!roof) return false;
  let walls = 0;
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (solidFor(get(x + dx, y, z + dz)) || solidFor(get(x + dx, y + 1, z + dz))) walls++;
  return walls >= 3;
}
export function standable(x, y, z) {
  return inside(x, y, z) && !solid(get(x, y, z)) && !solid(get(x, y + 1, z)) && solid(get(x, y - 1, z)) && get(x, y, z) !== T.WATER;
}
export function surfaceY(x, z) { return Z.top[z * W + x] + 1; }

// ---------------------------------------------------------------------
//  Связь с настоящим Minecraft
// ---------------------------------------------------------------------
export const BUILT = new Set([T.PLANKS, T.COBBLE, T.GLASS, T.DOOR, T.BED, T.FURNACE, T.LECTERN, T.TORCH]); // то, что строят руками
export const protKey = (x, y, z) => `${Z.origin.x + x},${Z.origin.y + y},${Z.origin.z + z}`;
export const isProt = (x, y, z) => Z.prot.has(protKey(x, y, z));
export function fromReal(id) {
  if (!id) return T.FIXED;
  const n = id.replace("minecraft:", "");
  if (n === "air" || n === "cave_air" || n === "void_air" || n === "light_block") return T.AIR;
  if (n === "water" || n === "flowing_water") return T.WATER;
  if (n === "sweet_berry_bush") return T.BUSH;
  if (n === "wheat") return T.CROP;
  if (n.endsWith("sapling")) return T.SAPLING;
  if (n === "torch") return T.TORCH;
  if (n === "fire" || n === "soul_fire") return T.FIRE;
  if (n === "lava" || n === "flowing_lava") return T.LAVA;
  if (n === "farmland") return T.FARMLAND;
  if (n === "furnace" || n === "lit_furnace") return T.FURNACE;
  if (n === "glass") return T.GLASS;
  if (n === "fence_gate" || n.endsWith("_fence_gate")) return T.DOOR;
  if (/_door$/.test(n) && !n.includes("trapdoor")) return T.DOOR; // настоящие двери проходимы: душа открывает их (live.js)
  // заборы, стены, решётки и стёкла-панели — непроходимы и не перепрыгиваются (высота 1.5)
  if (/(_fence|^fence|_wall|^iron_bars|^chain|_pane$|^glass_pane|^nether_brick_fence)$/.test(n) && !n.endsWith("_fence_gate")) return T.FENCE;
  if (n === "hay_block" || n === "bed" || /_bed$/.test(n)) return T.BED; // настоящие кровати — кровать и в мире душ
  if (n === "lectern") return T.LECTERN;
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
  if (/(short_grass|tall_grass|fern|flower|poppy|dandelion|tulip|orchid|allium|bluet|daisy|cornflower|lily_of|rose_bush|peony|lilac|sunflower|dead_bush|vine|snow_layer|pink_petals|leaf_litter|bush|seagrass|kelp|carpet)/.test(n) && !n.endsWith("_block")) return T.AIR;
  return T.FIXED;
}
export const TO_REAL = {
  [T.AIR]: "minecraft:air", [T.GROUND]: "minecraft:dirt", [T.STONE]: "minecraft:stone", [T.LOG]: "minecraft:oak_log",
  [T.LEAVES]: "minecraft:oak_leaves", [T.WATER]: "minecraft:water", [T.SAND]: "minecraft:sand", [T.COAL]: "minecraft:coal_ore",
  [T.IRON]: "minecraft:iron_ore", [T.PLANKS]: "minecraft:oak_planks", [T.COBBLE]: "minecraft:cobblestone", [T.TORCH]: "minecraft:torch",
  [T.CROP]: "minecraft:wheat", [T.BUSH]: "minecraft:sweet_berry_bush", [T.SAPLING]: "minecraft:oak_sapling",
  [T.FARMLAND]: "minecraft:farmland", [T.GRAVEL]: "minecraft:gravel", [T.FURNACE]: "minecraft:furnace", [T.GLASS]: "minecraft:glass",
  [T.DOOR]: "minecraft:fence_gate", [T.BED]: "minecraft:hay_block", [T.LECTERN]: "minecraft:lectern",
  [T.FIRE]: "minecraft:fire", [T.LAVA]: "minecraft:lava",
};
export const isLight = (t) => LIGHT.has(t);

// ---------------------------------------------------------------------
//  Природа: рост растений, звери, хищники, тьма
// ---------------------------------------------------------------------
export function growTree(x, y, z) {
  for (let dy = 1; dy < 5; dy++) if (solid(get(x, y + dy, z))) return false;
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

// виды зверей: вепрь, олень, кролик, волк (хищник)
export const KINDS = [
  { name: "вепрь", hp: 6, meat: 2, hide: 1, max: 5, flee: 3 },
  { name: "олень", hp: 8, meat: 3, hide: 2, max: 4, flee: 5, fast: true },
  { name: "кролик", hp: 3, meat: 1, hide: 1, max: 6, flee: 3, fast: true },
  { name: "волк", hp: 10, meat: 0, hide: 2, max: 2, predator: true },
];

export function natureStep(souls) {
  Z.step++;
  const night = isNight();
  // огонь: горит, гаснет, в прыжке (без настоящего Minecraft) сам перекидывается на дерево и листву
  if (Z.fires.size && Z.step % 3 === 0) {
    for (const [i, t] of [...Z.fires]) {
      if (t > 3) { Z.fires.set(i, t - 3); } else { const [x, y, z] = XYZ(i); set(x, y, z, T.AIR); continue; }
      if (Z.realNight !== null || Math.random() > 0.25) continue;
      const [x, y, z] = XYZ(i);
      const [dx, dy, dz] = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0]][Math.floor(Math.random() * 6)];
      if (BURNS.has(get(x + dx, y + dy, z + dz))) set(x + dx, y + dy, z + dz, T.FIRE);
    }
  }
  const area = W * D;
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
  }
  // аддон не добавляет в мир ни зверей, ни растений: только то, что есть в настоящем Minecraft
  for (const b of Z.beasts) {
    const K = KINDS[b.kind || 0];
    if (K.predator) { predatorStep(b, souls, night); continue; }
    if (Z.step % (K.fast ? 2 : 3)) continue;
    const nearS = souls.find((s) => s.age >= 1 && Math.abs(s.x - b.x) + Math.abs(s.z - b.z) <= K.flee);
    let dx, dz;
    if (nearS) { dx = Math.sign(b.x - nearS.x); dz = Math.sign(b.z - nearS.z); if (Math.random() < 0.5) dx = 0; else dz = 0; }
    else { const d = [[1, 0], [-1, 0], [0, 1], [0, -1], [0, 0]][Math.floor(Math.random() * 5)]; dx = d[0]; dz = d[1]; }
    creatureMove(b, dx, dz);
  }
  for (const sh of Z.shades) {
    if (!night && exposed(sh.x, sh.y + 1, sh.z)) sh.hp -= 1;
    if (Z.torches.size && lit(sh.x, sh.y, sh.z) && Math.random() < 0.3) sh.hp -= 1;
    if (Z.step % 3) continue;
    const tgt = closest(sh, souls, 10);
    if (!tgt) { const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)]; creatureMove(sh, d[0], d[1]); continue; }
    if (dist(sh, tgt) <= 1) { if (Math.random() < 0.6) tgt.hurt(2, null, "shade"); continue; }
    if (!creatureMove(sh, Math.sign(tgt.x - sh.x), 0)) creatureMove(sh, 0, Math.sign(tgt.z - sh.z));
  }
  Z.shades = Z.shades.filter((s) => s.hp > 0);
  Z.beasts = Z.beasts.filter((s) => s.hp > 0);
}
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z) + Math.abs(a.y - b.y);
function closest(c, list, r) { let t = null, bd = r; for (const o of list) { const d = dist(c, o); if (d < bd) { bd = d; t = o; } } return t; }
function predatorStep(w, souls, night) {
  w.hunger = (w.hunger || 0) + 1;
  if (Z.step % 2) return;
  const prey = Z.beasts.filter((b) => !KINDS[b.kind].predator);
  let tgt = w.hunger > 120 ? closest(w, prey, 10) : null;
  // голодный волк ночью нападает и на людей
  if (!tgt && w.hunger > 500 && night && !prey.length) tgt = closest(w, souls.filter((s) => s.age >= 1), 6);
  if (!tgt) { const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(Math.random() * 4)]; creatureMove(w, d[0], d[1]); return; }
  if (dist(w, tgt) <= 1) {
    if (tgt.hurt) tgt.hurt(3, null, "wolf");
    else { tgt.hp -= 4; if (tgt.hp <= 0) w.hunger = 0; }
    return;
  }
  if (!creatureMove(w, Math.sign(tgt.x - w.x), 0)) creatureMove(w, 0, Math.sign(tgt.z - w.z));
}
export function creatureMove(c, dx, dz) {
  if (!dx && !dz) return false;
  c.dir = dx > 0 ? 1 : dx < 0 ? 3 : dz > 0 ? 2 : 0;
  const nx = c.x + dx, nz = c.z + dz;
  for (const dy of [0, 1, -1, -2]) {
    const ny = c.y + dy;
    if (!inside(nx, ny, nz)) continue;
    const f = get(nx, ny, nz), h = get(nx, ny + 1, nz), b = get(nx, ny - 1, nz);
    if (!solidFor(f) && !solidFor(h) && (solid(b) || f === T.WATER)) { c.x = nx; c.y = ny; c.z = nz; return true; }
  }
  return false;
}

// ---------------------------------------------------------------------
//  Искусства — тайные законы мира. Последовательности звуков случайны в
//  каждом мире; души о них ничего не знают. Каждое требует маны.
// ---------------------------------------------------------------------
export const NSYM = 16;
export const CMD_DEFS = [
  { id: "light", len: 4, mana: 3, name: "Свет", d: "в воздухе вспыхивает огонёк" },
  { id: "heal", len: 4, mana: 5, name: "Исцеление", d: "раны говорящего затягиваются" },
  { id: "bloom", len: 4, mana: 4, name: "Рост", d: "из земли вырастает куст с ягодами" },
  { id: "stone", len: 5, mana: 3, name: "Твердь", d: "из воздуха возникает камень" },
  { id: "water", len: 5, mana: 4, name: "Родник", d: "из земли бьёт вода" },
  { id: "smite", len: 5, mana: 6, name: "Удар", d: "существо перед говорящим получает сильный урон" },
  { id: "fire", len: 5, mana: 6, name: "Пламя", d: "жар обжигает существо впереди и жарит мясо в руках" },
  { id: "wind", len: 5, mana: 5, name: "Ветер", d: "существо впереди отбрасывает назад" },
  { id: "shield", len: 6, mana: 6, name: "Щит", d: "на время раны становятся вдвое легче" },
  { id: "call", len: 6, mana: 8, name: "Зов", d: "голос души слышит Наблюдатель" },
  { id: "world", len: 7, mana: 15, name: "Взлом мира", d: "душа меняет мир снаружи: погоду и время" },
];
export function makeCommands() {
  return CMD_DEFS.map((c) => ({ id: c.id, seq: Array.from({ length: c.len }, () => Math.floor(Math.random() * NSYM)), found: false }));
}
const SYLL = ["ра", "ки", "со", "ну", "тэ", "ми", "ло", "ва", "зу", "фи", "ка", "де", "йо", "ша", "па", "ин", "ор", "лу", "гэ", "ям", "ти", "бо", "эс", "ха"];
export function makeSyllables() {
  const pool = [...SYLL], out = [];
  for (let i = 0; i < NSYM; i++) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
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
