// =====================================================================
//  Флактлайт: Цивилизация душ
//  Души растут, учатся, добывают ресурсы, строят дома и рожают потомков.
//  Всё управляется Кристаллом Наблюдателя — команды вводить не нужно.
// =====================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { ActionFormData } from "@minecraft/server-ui";

const SOUL = "fl:fluctlight";
const CRYSTAL = "fl:observer_crystal";
const LOOP = 10;                 // тиков между шагами симуляции
const DAY = 240;                 // длина «дня души» в шагах симуляции
const MAX_POP = 40;
const SPEEDS = [0, 1, 5, 20, 100];

const STAGES = ["Зерно", "Ребёнок", "Взрослый", "Старейшина"];
const STAGE_EVENTS = ["fl:to_seed", "fl:to_child", "fl:to_adult", "fl:to_elder"];
const STAGE_AGE = [0, 120, 480, 4800];   // возраст (в шагах) перехода на стадию
const ELDER_DEATH_AGE = 14000;

const ERAS = [
  { name: "Эпоха Пробуждения", need: 0 },
  { name: "Эпоха Камня", need: 150 },
  { name: "Эпоха Земледелия", need: 500 },
  { name: "Эпоха Ремёсел", need: 1200 },
  { name: "Эпоха Сияющей Башни", need: 2600 },
];

const SKILLS = { wood: "Рубка", mine: "Добыча", build: "Стройка", farm: "Земледелие", hunt: "Охота", combat: "Бой", lore: "Знание" };

// ---------------------------------------------------------------------
//  Утилиты
// ---------------------------------------------------------------------
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fl = Math.floor;
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const lvl = (xp) => fl(Math.sqrt((xp || 0) / 6));

function overworld() { return world.getDimension("overworld"); }

function getB(dim, x, y, z) {
  try { return dim.getBlock({ x: fl(x), y: fl(y), z: fl(z) }); } catch { return undefined; }
}
function tid(dim, x, y, z) {
  const b = getB(dim, x, y, z);
  return b ? b.typeId : undefined;
}
function setB(dim, x, y, z, id) {
  const b = getB(dim, x, y, z);
  if (!b) return false;
  try { b.setType(id); return true; } catch { return false; }
}

const PASSABLE_RE = /(short_grass|tall_grass|^minecraft:fern|large_fern|flower|poppy|dandelion|tulip|orchid|allium|bluet|daisy|cornflower|lily_of|rose_bush|peony|lilac|sunflower|dead_bush|torch|snow_layer|sapling|vine|carpet|wheat|carrots|potatoes|beetroot|sweet_berry|pink_petals|leaf_litter|bush|seagrass|kelp|button|lever|rail|pressure_plate)/;
function passable(id) {
  if (!id) return false;
  if (id === "minecraft:air" || id === "minecraft:cave_air" || id === "minecraft:water" || id === "minecraft:flowing_water") return true;
  if (id.endsWith("_block") || id === "minecraft:grass_block") return false;
  return PASSABLE_RE.test(id);
}
const isAir = (id) => id === "minecraft:air" || id === "minecraft:cave_air";
const isLog = (id) => !!id && (id.endsWith("_log") || id.endsWith("_stem")) && !id.includes("stripped");
const isLeaves = (id) => !!id && (id.endsWith("leaves") || id.includes("wart_block"));
const isWater = (id) => id === "minecraft:water" || id === "minecraft:flowing_water";
const STONE_RE = /^minecraft:(stone|cobblestone|andesite|diorite|granite|deepslate|cobbled_deepslate|tuff|calcite|sandstone|mossy_cobblestone)$/;
const PROTECTED_RE = /(chest|planks|bed|door|furnace|crafting|glass|brick|wool|concrete|torch|lantern|sign|barrel|shulker|anvil|bookshelf|stairs|slab|fence|wall|table|smoker|hopper|beacon|quartz|obsidian|bedrock|spawner|portal|rail)/;

// Найти высоту, на которой можно стоять, рядом с y
function standY(dim, x, z, y) {
  const by = fl(y);
  for (const dy of [0, 1, -1, -2, -3, -4, -5, -6]) {
    const yy = by + dy;
    const feet = tid(dim, x, yy, z), head = tid(dim, x, yy + 1, z), below = tid(dim, x, yy - 1, z);
    if (passable(feet) && passable(head) && below && !passable(below)) return yy;
  }
  return null;
}
// Найти поверхность земли сверху вниз
function groundY(dim, x, z, refY, ignoreTrees = true) {
  for (let y = fl(refY) + 20; y > fl(refY) - 24; y--) {
    const id = tid(dim, x, y, z);
    if (!id) continue;
    if (passable(id)) continue;
    if (ignoreTrees && (isLeaves(id) || isLog(id))) continue;
    return y;
  }
  return null;
}

// ---------------------------------------------------------------------
//  Состояние поселения (хранится в мире)
// ---------------------------------------------------------------------
let S = null;
function defaultSettlement() {
  return {
    founded: false, center: null, wood: 10, stone: 0, food: 20, knowledge: 0, era: 0,
    simTime: 0, day: 0, births: 0, deaths: 0, speed: 1, sky: true, showThoughts: true,
    cells: [], buildings: [], project: null, quarry: null, chronicle: [], foundOres: [],
  };
}
function loadS() {
  try { const raw = world.getDynamicProperty("fl:settlement"); S = raw ? Object.assign(defaultSettlement(), JSON.parse(raw)) : defaultSettlement(); }
  catch { S = defaultSettlement(); }
}
function saveS() {
  try {
    if (S.chronicle.length > 40) S.chronicle = S.chronicle.slice(-40);
    world.setDynamicProperty("fl:settlement", JSON.stringify(S));
  } catch (e) { console.warn("fl save: " + e); }
}
function chronicle(text, announce = false) {
  S.chronicle.push({ d: S.day, t: text });
  if (announce) world.sendMessage("§b[Летопись] §f" + text);
}

// ---------------------------------------------------------------------
//  Души
// ---------------------------------------------------------------------
const souls = new Map();   // id -> данные души (кэш)
const minds = new Map();   // id -> текущая задача (не сохраняется)
const names = new Map();   // id -> имя (для сообщений о смерти)

const SYL1 = ["А", "Э", "Ки", "Ли", "Ми", "Ра", "Со", "Та", "Ю", "Ве", "Ни", "Ка", "Фе", "Ло", "Ри", "Иа", "Зе", "Ору", "Се", "Ха"];
const SYL2 = ["ра", "ли", "но", "ми", "рен", "та", "ри", "ни", "ус", "ка", "лин", "ра", "эн", "ори", "ан", "ис", "ая", "вин", "ла", "те"];
function genName() { let n = pick(SYL1) + pick(SYL2); if (Math.random() < 0.4) n += pick(SYL2); return n; }

function newSoul(gen, parents, traits, skills) {
  return {
    name: genName(), gen, age: 0, stage: 0, born: S.day, parents: parents || [],
    traits: traits || { cur: Math.random(), brave: Math.random(), dil: Math.random(), kind: Math.random() },
    skills: skills || { wood: 0, mine: 0, build: 0, farm: 0, hunt: 0, combat: 0, lore: 0 },
    mem: [], thought: "...", repro: 0,
  };
}
function getSoul(e) {
  let s = souls.get(e.id);
  if (s) return s;
  try { const raw = e.getDynamicProperty("fl:soul"); if (raw) s = JSON.parse(raw); } catch { }
  if (!s) {
    s = newSoul(1);
    if (!S.founded) found(e, s);
    else chronicle(`Новая душа ${s.name} пробудилась в мире.`, true);
  }
  souls.set(e.id, s);
  names.set(e.id, s.name);
  return s;
}
function saveSoul(e, s) { try { e.setDynamicProperty("fl:soul", JSON.stringify(s)); } catch { } }

function found(e, s) {
  const l = e.location;
  const gy = groundY(e.dimension, l.x, l.z, l.y) ?? fl(l.y) - 1;
  S.founded = true;
  S.center = { x: fl(l.x), y: gy, z: fl(l.z) };
  chronicle(`Первая душа ${s.name} пробудилась. Здесь начнётся цивилизация.`, true);
}

function remember(s, text) {
  s.mem.push(`[д.${S.day}] ${text}`);
  if (s.mem.length > 8) s.mem.shift();
}

function gainXp(e, s, skill, amount) {
  const before = lvl(s.skills[skill]);
  const mult = (1 + s.traits.cur * 0.6) * (s.stage === 1 ? 1.6 : 1);
  s.skills[skill] = (s.skills[skill] || 0) + amount * mult;
  S.knowledge += amount * mult * 0.25;
  const after = lvl(s.skills[skill]);
  if (after > before) {
    remember(s, `Я стал лучше: ${SKILLS[skill]} ур. ${after}`);
    try { e.dimension.spawnParticle("minecraft:villager_happy", { x: e.location.x, y: e.location.y + 1.8, z: e.location.z }); } catch { }
  }
}

// --- мысли ---
const T = {
  seed: ["Что это за свет?..", "Я... существую?", "Мир такой большой.", "Кто я?", "Тёплое солнце...", "Мне любопытно всё вокруг."],
  wander: ["Просто гуляю.", "Интересно, что там дальше?", "Хороший день.", "Думаю о будущем.", "Слушаю ветер."],
  wood: ["Нужно дерево для домов.", "Это дерево подойдёт.", "Руби, руби...", "Дерево — основа всего."],
  mine: ["Камень крепче дерева.", "Копаю глубже.", "Может, найду руду?", "Камень для новых стен."],
  build: ["Строю дом для семьи.", "Ещё один блок...", "Скоро здесь будет дом!", "Я горжусь этой стройкой."],
  hunt: ["Нужна еда для всех.", "Догоню!", "Спасибо тебе, зверь.", "Голодных быть не должно."],
  forage: ["Собираю семена.", "Трава шепчет.", "Немного еды не помешает."],
  farm: ["Ухаживаю за полем.", "Расти, пшеница!", "Земля благодарна за заботу."],
  teach: ["Передаю знания детям.", "Учись, малыш.", "Знание не должно исчезнуть."],
  learn: ["Смотрю, как работают взрослые.", "Я тоже так научусь!", "Как интересно!"],
  explore: ["Хочу увидеть край мира.", "Что за теми холмами?", "Я исследую земли."],
  rest: ["Ночь. Отдыхаю дома.", "Звёзды красивые.", "Завтра будет новый день."],
  defend: ["Монстр! Я защищу всех!", "Не подходи к деревне!", "За наш дом!"],
  hide: ["Страшно... прячусь.", "Скорее домой!"],
  hungry: ["Я голоден...", "Еды не хватает."],
  noMat: ["Не хватает материалов для стройки.", "Нужно больше ресурсов."],
};
function think(s, key, custom) {
  s.thought = custom || pick(T[key] || T.wander);
}

// ---------------------------------------------------------------------
//  Поиск целей
// ---------------------------------------------------------------------
function scanNear(dim, c, radius, tries, test, ys = [-4, 8]) {
  let best = null, bd = 1e9;
  for (let i = 0; i < tries; i++) {
    const x = fl(c.x + rnd(-radius, radius)), z = fl(c.z + rnd(-radius, radius));
    for (let y = fl(c.y) + ys[1]; y >= fl(c.y) + ys[0]; y--) {
      const id = tid(dim, x, y, z);
      if (id && test(id, x, y, z)) {
        const d = Math.hypot(x - c.x, z - c.z);
        if (d < bd) { bd = d; best = { x, y, z, id }; }
        break;
      }
    }
  }
  return best;
}
function findTree(dim, c) {
  const hit = scanNear(dim, c, 22, 60, (id) => isLog(id), [-3, 10]);
  if (!hit) return null;
  let y = hit.y;
  while (isLog(tid(dim, hit.x, y - 1, hit.z))) y--;
  let top = y;
  while (isLog(tid(dim, hit.x, top + 1, hit.z)) && top - y < 25) top++;
  // настоящее дерево — с листвой сверху
  let leafy = false;
  for (let dy = 0; dy <= 2 && !leafy; dy++)
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
      if (isLeaves(tid(dim, hit.x + dx, top + dy, hit.z + dz))) { leafy = true; break; }
  if (!leafy) return null;
  return { x: hit.x, y, z: hit.z, top };
}
function findForage(dim, c) {
  return scanNear(dim, c, 14, 40, (id) => (/(short_grass|tall_grass|fern|sweet_berry_bush)/.test(id) && !id.endsWith("_block")) || id === "minecraft:grass_block", [-3, 4]);
}
function findAnimal(dim, loc) {
  const types = ["minecraft:cow", "minecraft:pig", "minecraft:sheep", "minecraft:chicken", "minecraft:rabbit"];
  let best = null, bd = 1e9;
  for (const t of types) {
    for (const a of dim.getEntities({ type: t, location: loc, maxDistance: 26 })) {
      const d = dist3(a.location, loc);
      if (d < bd) { bd = d; best = a; }
    }
  }
  return best;
}
function monsterNear(dim, loc, r) {
  try { return dim.getEntities({ families: ["monster"], location: loc, maxDistance: r })[0]; } catch { return undefined; }
}

// ---------------------------------------------------------------------
//  Участки и чертежи построек
// ---------------------------------------------------------------------
const CELL = 9;
function cellWorld(gx, gz) { return { x: S.center.x + gx * CELL, z: S.center.z + gz * CELL }; }
function cellUsed(gx, gz) { return S.cells.some((c) => c.gx === gx && c.gz === gz); }

function plotOk(dim, x, z, r) {
  const gy = groundY(dim, x, z, S.center.y);
  if (gy == null) return null;
  if (Math.abs(gy - S.center.y) > 10) return null;
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    for (let y = gy - 1; y <= gy + 6; y++) {
      const id = tid(dim, x + dx, y, z + dz);
      if (id === undefined) return null;
      if (PROTECTED_RE.test(id) || isLog(id)) return null;
      if (y === gy && (isWater(id) || id === "minecraft:lava")) return null;
    }
  }
  return gy;
}
function reservePlot(type, r, center = false) {
  const dim = overworld();
  if (center && !cellUsed(0, 0)) {
    const gy = plotOk(dim, S.center.x, S.center.z, r);
    if (gy != null) {
      S.cells.push({ gx: 0, gz: 0, type });
      return { x: S.center.x, y: gy, z: S.center.z };
    }
  }
  const cand = [];
  for (let gx = -5; gx <= 5; gx++) for (let gz = -5; gz <= 5; gz++) {
    if ((gx === 0 && gz === 0) || cellUsed(gx, gz)) continue;
    cand.push({ gx, gz, d: Math.hypot(gx, gz) + Math.random() * 0.3 });
  }
  cand.sort((a, b) => a.d - b.d);
  for (const c of cand.slice(0, 14)) {
    const w = cellWorld(c.gx, c.gz);
    const gy = plotOk(dim, w.x, w.z, r);
    if (gy != null) { S.cells.push({ gx: c.gx, gz: c.gz, type }); return { x: w.x, y: gy, z: w.z }; }
    if (getB(dim, w.x, S.center.y, w.z)) S.cells.push({ gx: c.gx, gz: c.gz, type: "bad" });
  }
  return null;
}

function faceToCenter(x, z) {
  const dx = S.center.x - x, dz = S.center.z - z;
  if (Math.abs(dx) > Math.abs(dz)) return dx > 0 ? "e" : "w";
  return dz > 0 ? "s" : "n";
}

const MATS = [
  { floor: "minecraft:oak_planks", wall: "minecraft:oak_planks", corner: "minecraft:oak_log", roof: "minecraft:oak_planks", window: "minecraft:air" },
  { floor: "minecraft:oak_planks", wall: "minecraft:cobblestone", corner: "minecraft:oak_log", roof: "minecraft:spruce_planks", window: "minecraft:air" },
  { floor: "minecraft:spruce_planks", wall: "minecraft:cobblestone", corner: "minecraft:spruce_log", roof: "minecraft:spruce_planks", window: "minecraft:air" },
  { floor: "minecraft:spruce_planks", wall: "minecraft:stone_bricks", corner: "minecraft:dark_oak_log", roof: "minecraft:dark_oak_planks", window: "minecraft:glass" },
  { floor: "minecraft:birch_planks", wall: "minecraft:quartz_block", corner: "minecraft:stone_bricks", roof: "minecraft:dark_oak_planks", window: "minecraft:glass" },
];

function foundation(plan, r) {
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -1; dy >= -4; dy--) plan.push([dx, dy, dz, "fl:fill"]);
}
function clearAbove(plan, r, h) {
  for (let dy = 1; dy <= h; dy++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) plan.push([dx, dy, dz, "minecraft:air"]);
}

function planHouse(p) {
  const m = MATS[clamp(p.era, 0, 4)], plan = [], r = 2;
  foundation(plan, r);
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) plan.push([dx, 0, dz, m.floor]);
  clearAbove(plan, r, 6);
  const door = { n: [0, -2], s: [0, 2], w: [-2, 0], e: [2, 0] }[p.face];
  for (let dy = 1; dy <= 3; dy++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    const edge = Math.abs(dx) === r || Math.abs(dz) === r;
    if (!edge) continue;
    const corner = Math.abs(dx) === r && Math.abs(dz) === r;
    if (dx === door[0] && dz === door[1] && dy <= 2) continue;
    const mid = (dx === 0 || dz === 0);
    if (corner) plan.push([dx, dy, dz, m.corner]);
    else if (mid && dy === 2) plan.push([dx, dy, dz, m.window]);
    else plan.push([dx, dy, dz, m.wall]);
  }
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) plan.push([dx, 4, dz, m.roof]);
  if (p.era >= 1) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) plan.push([dx, 5, dz, m.roof]);
  const opp = [-Math.sign(door[0]) || 1, -Math.sign(door[1]) || 1];
  plan.push([opp[0], 1, opp[1], p.era >= 1 ? "minecraft:lantern" : "minecraft:torch"]);
  if (p.era >= 2) plan.push([-opp[0], 1, opp[1], "minecraft:crafting_table"]);
  return plan;
}
function planFarm(p) {
  const plan = [];
  foundation(plan, 3);
  clearAbove(plan, 3, 3);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++)
    plan.push([dx, 0, dz, dx === 0 && dz === 0 ? "minecraft:water" : "minecraft:farmland"]);
  for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++)
    if (Math.abs(dx) === 3 || Math.abs(dz) === 3) { plan.push([dx, 0, dz, "minecraft:cobblestone"]); if (!(dx === 0 && dz === -3)) plan.push([dx, 1, dz, "minecraft:oak_fence"]); }
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++)
    if (dx || dz) plan.push([dx, 1, dz, "minecraft:wheat"]);
  return plan;
}
function planTower(p) {
  const plan = [];
  foundation(plan, 2);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) plan.push([dx, 0, dz, "minecraft:cobblestone"]);
  clearAbove(plan, 2, 13);
  for (let dy = 1; dy <= 9; dy++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++)
    plan.push([dx, dy, dz, (dx || dz) ? "minecraft:stone_bricks" : "minecraft:ladder"]);
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) plan.push([dx, 10, dz, (dx || dz) ? "minecraft:stone_bricks" : "minecraft:air"]);
  for (const [dx, dz] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) plan.push([dx, 11, dz, "minecraft:lantern"]);
  return plan;
}
function planSoulTower(p) {
  const plan = [], r = 3, H = 24;
  foundation(plan, r);
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) plan.push([dx, 0, dz, "minecraft:quartz_block"]);
  clearAbove(plan, r, H + 7);
  for (let dy = 1; dy <= H; dy++) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
    if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
    if (dz === r && dx === 0 && dy <= 2) continue;
    const mid = (dx === 0 || dz === 0);
    plan.push([dx, dy, dz, mid && dy % 4 === 2 ? "minecraft:glass" : "minecraft:quartz_block"]);
  }
  for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) plan.push([dx, H + 1, dz, "minecraft:quartz_block"]);
  for (let dy = H + 2; dy <= H + 5; dy++) plan.push([0, dy, 0, "minecraft:quartz_block"]);
  plan.push([0, H + 6, 0, "minecraft:sea_lantern"]);
  plan.push([0, 1, 0, "minecraft:sea_lantern"]);
  return plan;
}
const PLANS = { house: planHouse, farm: planFarm, tower: planTower, soul_tower: planSoulTower };
const BNAMES = { house: "дом", farm: "ферму", tower: "сторожевую башню", soul_tower: "Сияющую Башню" };

const planCache = new Map();
function planOf(p) {
  const key = `${p.type}|${p.x}|${p.y}|${p.z}|${p.era}|${p.face}`;
  let pl = planCache.get(key);
  if (!pl) { pl = PLANS[p.type](p); planCache.clear(); planCache.set(key, pl); }
  return pl;
}
function costOf(id) {
  if (id === "minecraft:air" || id === "fl:fill" || id === "minecraft:water" || id === "minecraft:farmland" || id === "minecraft:wheat") return null;
  if (/(cobblestone|stone_bricks|glass|quartz|sea_lantern)/.test(id)) return "stone";
  return "wood";
}
// Пропустить уже готовые блоки; вернуть следующий нужный
function nextPlanBlock(dim, p) {
  const plan = planOf(p);
  let guard = 0;
  while (p.i < plan.length && guard++ < 400) {
    const [dx, dy, dz, id] = plan[p.i];
    const x = p.x + dx, y = p.y + dy, z = p.z + dz;
    const cur = tid(dim, x, y, z);
    if (cur === undefined) return null; // чанк не загружен
    if (id === "fl:fill" ? !passable(cur) : cur === id) { p.i++; continue; }
    if (id === "minecraft:air" && isAir(cur)) { p.i++; continue; }
    return { x, y, z, id, dx, dy, dz };
  }
  return p.i >= plan.length ? "done" : null;
}
function placePlanBlock(dim, b) {
  if (b.id === "fl:fill") return setB(dim, b.x, b.y, b.z, "minecraft:dirt");
  if (b.id === "minecraft:wheat" || b.id === "minecraft:torch" || b.id === "minecraft:lantern") {
    const ok = setB(dim, b.x, b.y, b.z, b.id);
    return ok;
  }
  return setB(dim, b.x, b.y, b.z, b.id);
}

function startProject(type) {
  const r = type === "soul_tower" ? 3 : type === "farm" ? 3 : 2;
  const spot = reservePlot(type, r, type === "soul_tower");
  if (!spot) return false;
  S.project = { type, x: spot.x, y: spot.y, z: spot.z, era: S.era, face: faceToCenter(spot.x, spot.z), i: 0 };
  chronicle(`Души начали строить ${BNAMES[type]}.`);
  return true;
}
function finishProject() {
  const p = S.project;
  S.buildings.push({ type: p.type, x: p.x, y: p.y, z: p.z, era: p.era, day: S.day });
  const n = S.buildings.filter((b) => b.type === p.type).length;
  if (p.type === "soul_tower") chronicle(`Сияющая Башня возведена! Цивилизация душ достигла вершины.`, true);
  else chronicle(`Построен ${p.type === "house" ? `дом №${n}` : p.type === "farm" ? `ферма №${n}` : "сторожевая башня"}.`, p.type !== "house" || n % 3 === 1);
  S.knowledge += 15;
  S.project = null;
  try { overworld().playSound("random.levelup", { x: p.x, y: p.y + 2, z: p.z }); } catch { }
}
let projectRetry = 0;
function chooseProject(pop) {
  if (S.project || !S.founded || loopN < projectRetry) return;
  projectRetry = loopN + 30;
  const count = (t) => S.buildings.filter((b) => b.type === t).length;
  const houses = count("house");
  if (houses === 0 || pop >= 2 + houses * 3 - 1) { if (houses < 24) startProject("house"); return; }
  if (S.era >= 2 && count("farm") < Math.ceil(pop / 4)) { startProject("farm"); return; }
  if (S.era >= 3 && count("tower") === 0) { startProject("tower"); return; }
  if (S.era >= 4 && count("soul_tower") === 0) { startProject("soul_tower"); return; }
  if (S.wood > 80 && houses < 16) startProject("house");
}

// Карьер
function quarryBlocks(q) {
  const list = [];
  for (let d = 0; d < 12; d++) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) list.push({ x: q.x + dx, y: q.y - d, z: q.z + dz });
  return list;
}
function nextQuarryBlock(dim) {
  if (!S.quarry) {
    const spot = reservePlot("quarry", 1);
    if (!spot) return null;
    S.quarry = { x: spot.x, y: spot.y, z: spot.z, i: 0 };
    chronicle("Души начали копать карьер.");
  }
  const list = quarryBlocks(S.quarry);
  while (S.quarry.i < list.length) {
    const b = list[S.quarry.i];
    const id = tid(dim, b.x, b.y, b.z);
    if (id === undefined) return null;
    if (isWater(id) || id === "minecraft:lava" || id === "minecraft:bedrock") { S.quarry = null; return null; }
    if (isAir(id) || passable(id)) { S.quarry.i++; continue; }
    return { ...b, id };
  }
  S.quarry = null;
  return null;
}

// ---------------------------------------------------------------------
//  Движение (по шагам, как «шагающая» душа)
// ---------------------------------------------------------------------
function moveStep(e, m) {
  const t = m.goto;
  if (!t) return;
  const dim = e.dimension, p = e.location;
  const d = dist2(p, t);
  if (d < 0.35) { m.goto = null; return; }
  const sp = S.speed;
  const step = Math.min(d, 0.22 * Math.max(1, sp * 0.5), 6);
  let nx = p.x + (t.x - p.x) / d * step, nz = p.z + (t.z - p.z) / d * step;
  let ny;
  if (step > 1.1) {
    // при сильном ускорении души «скользят» сквозь время большими шагами
    const gy = groundY(dim, nx, nz, p.y + 2, false);
    ny = gy == null ? null : gy + 1;
    if (ny != null && !passable(tid(dim, nx, ny, nz))) ny = null;
  } else ny = standY(dim, nx, nz, p.y);
  if (ny == null) {
    // обойти препятствие
    const side = (m.stuck % 2 ? 1 : -1);
    nx = p.x + (-(t.z - p.z) / d) * step * side; nz = p.z + ((t.x - p.x) / d) * step * side;
    ny = standY(dim, nx, nz, p.y);
    m.stuck = (m.stuck || 0) + 1;
    if (m.stuck > 30) {
      const gy = groundY(dim, t.x, t.z, t.y ?? p.y, false);
      if (gy != null) {
        try { dim.spawnParticle("minecraft:basic_portal_particle", p); } catch { }
        e.teleport({ x: t.x + 0.5, y: gy + 1, z: t.z + 0.5 });
      }
      m.stuck = 0; m.goto = null;
      return;
    }
    if (ny == null) return;
  }
  try { e.teleport({ x: nx, y: ny, z: nz }, { facingLocation: { x: t.x, y: ny + 1.6, z: t.z } }); } catch { }
}

// ---------------------------------------------------------------------
//  Выбор задачи
// ---------------------------------------------------------------------
function setFree(e, m, free) {
  if (m.free === free) return;
  m.free = free;
  try { e.triggerEvent(free ? "fl:free" : "fl:busy"); } catch { }
}
function standPointNear(target, from, radius) {
  // точка рядом с целью со стороны души, снаружи постройки
  const d = Math.max(0.01, dist2(target, from));
  return { x: target.x + (from.x - target.x) / d * radius, y: target.y, z: target.z + (from.z - target.z) / d * radius };
}

function weightedPick(opts) {
  const total = opts.reduce((a, o) => a + Math.max(0, o.w), 0);
  let r = Math.random() * total;
  for (const o of opts) { r -= Math.max(0, o.w); if (r <= 0) return o.k; }
  return opts[opts.length - 1]?.k;
}

function chooseTask(e, s, m, ctx) {
  const dim = e.dimension, loc = e.location, tr = s.traits;
  m.task = null; m.goto = null; m.work = 0; m.time = 0; m.stuck = 0;
  m.target = null; m.animal = null; m.other = null; m.reach = 2;
  const night = ctx.night;
  const home = S.center || loc;

  if (s.stage === 0) {
    m.task = "wander"; m.goto = { x: home.x + rnd(-6, 6), y: home.y, z: home.z + rnd(-6, 6) };
    think(s, "seed"); return;
  }
  if (night && ctx.houses.length && (s.stage === 1 || tr.brave < 0.6)) {
    const h = ctx.houses.reduce((a, b) => (dist2(a, loc) < dist2(b, loc) ? a : b));
    m.task = "rest"; m.goto = { x: h.x + 0.5, y: h.y + 1, z: h.z + 0.5 }; think(s, "rest"); return;
  }

  let k;
  if (s.stage === 1) {
    k = weightedPick([
      { k: "forage", w: 2 }, { k: "wood", w: 0.8 }, { k: "learn", w: 1.5 }, { k: "explore", w: 0.6 + tr.cur }, { k: "wander", w: 0.6 },
    ]);
  } else {
    const p = S.project;
    const needWood = S.wood < 40, needStone = S.era >= 1 && S.stone < 40;
    const foodLow = S.food < ctx.pop * 6;
    const farms = S.buildings.filter((b) => b.type === "farm");
    k = weightedPick([
      { k: "build", w: p && ctx.builders < 4 ? (4 + lvl(s.skills.build) * 0.3) * (0.6 + tr.dil) : 0 },
      { k: "wood", w: (needWood ? 3 : 1) * (0.6 + tr.dil * 0.6) },
      { k: "mine", w: S.era >= 1 ? (needStone ? 3 : 0.8) : 0 },
      { k: "hunt", w: (foodLow ? 3 : 0.4) * (0.5 + tr.brave) },
      { k: "forage", w: foodLow ? 1.2 : 0.3 },
      { k: "farm", w: farms.length ? (foodLow ? 3.5 : 1) : 0 },
      { k: "teach", w: ctx.children > 0 ? (s.stage === 3 ? 3 : 0.6 * tr.kind) : 0 },
      { k: "explore", w: tr.cur * 0.8 },
      { k: "wander", w: 0.3 },
    ]);
  }

  switch (k) {
    case "wood": {
      const t = findTree(dim, loc);
      if (!t) break;
      m.task = "wood"; m.target = t; m.goto = standPointNear(t, loc, 1.3); m.reach = 2.6; m.cost = (t.top - t.y + 1) * 8;
      think(s, "wood"); return;
    }
    case "mine": {
      const b = nextQuarryBlock(dim);
      if (!b) break;
      m.task = "mine"; m.target = b; m.goto = { x: b.x + 0.5, y: b.y, z: b.z + 0.5 }; m.reach = 3.2; m.cost = 8;
      think(s, "mine"); return;
    }
    case "build": {
      const b = nextPlanBlock(dim, S.project);
      if (b === "done") { finishProject(); break; }
      if (!b) break;
      const res = costOf(b.id);
      if (res && S[res] < 1) { think(s, "noMat"); m.task = res === "wood" ? "wood" : "mine"; return chooseTaskForced(e, s, m, res === "wood" ? "wood" : "mine"); }
      const r = S.project.type === "soul_tower" ? 5 : S.project.type === "farm" ? 4.5 : 3.8;
      m.task = "build"; m.target = b; m.goto = standPointNear({ x: S.project.x, y: S.project.y, z: S.project.z }, loc, r);
      m.reach = r + 4; m.cost = 4; m.standR = r;
      think(s, "build"); return;
    }
    case "hunt": {
      const a = findAnimal(dim, loc);
      if (!a) { k = "forage"; break; }
      m.task = "hunt"; m.animal = a; m.goto = { ...a.location }; m.reach = 2.2; m.cost = 6;
      think(s, "hunt"); return;
    }
    case "farm": {
      const farms = S.buildings.filter((b) => b.type === "farm");
      const f = pick(farms);
      m.task = "farm"; m.target = f; m.goto = standPointNear(f, loc, 3.5); m.reach = 5; m.cost = 30;
      think(s, "farm"); return;
    }
    case "teach":
    case "learn": {
      const want = k === "teach" ? (o) => o.stage === 1 : (o) => o.stage >= 2;
      const other = ctx.list.find(([oe, os]) => oe.id !== e.id && want(os) && dist3(oe.location, loc) < 40);
      if (!other) break;
      m.task = k; m.other = other[0]; m.goto = { ...other[0].location }; m.reach = 2.5; m.cost = 30;
      think(s, k, k === "teach" ? `Учу ${other[1].name} всему, что знаю.` : `Учусь у ${other[1].name}.`); return;
    }
    case "explore": {
      const a = Math.random() * Math.PI * 2, r = rnd(20, 45);
      m.task = "explore"; m.goto = { x: home.x + Math.cos(a) * r, y: home.y, z: home.z + Math.sin(a) * r }; m.reach = 2; m.cost = 10;
      think(s, "explore"); return;
    }
  }
  if (k === "forage" || !m.task) {
    const g = findForage(dim, loc);
    if (g && (k === "forage" || Math.random() < 0.5)) {
      m.task = "forage"; m.target = g; m.goto = { x: g.x + 0.5, y: g.y, z: g.z + 0.5 }; m.reach = 1.8; m.cost = 6;
      think(s, "forage"); return;
    }
  }
  m.task = "wander"; m.goto = { x: home.x + rnd(-10, 10), y: home.y, z: home.z + rnd(-10, 10) }; m.reach = 1.5; m.cost = 0;
  think(s, "wander");
}
function chooseTaskForced(e, s, m, k) {
  const dim = e.dimension, loc = e.location;
  if (k === "wood") {
    const t = findTree(dim, loc);
    if (t) { m.task = "wood"; m.target = t; m.goto = standPointNear(t, loc, 1.3); m.reach = 2.6; m.cost = (t.top - t.y + 1) * 8; return; }
  } else {
    const b = nextQuarryBlock(dim);
    if (b) { m.task = "mine"; m.target = b; m.goto = { x: b.x + 0.5, y: b.y, z: b.z + 0.5 }; m.reach = 3.2; m.cost = 8; return; }
  }
  m.task = "wander"; m.goto = { x: loc.x + rnd(-6, 6), y: loc.y, z: loc.z + rnd(-6, 6) }; m.reach = 1.5; m.cost = 0;
}

// ---------------------------------------------------------------------
//  Выполнение задачи
// ---------------------------------------------------------------------
function workRate(s, skill) { return 1 + lvl(s.skills[skill]) * 0.25 + s.traits.dil * 0.3; }

function doTask(e, s, m, dt) {
  const dim = e.dimension, loc = e.location;
  m.time = (m.time || 0) + dt;
  if (m.time > 900) { m.task = null; return; }

  // цель-сущность двигается
  if (m.task === "hunt") {
    if (!m.animal?.isValid) { m.task = null; return; }
    m.goto = { ...m.animal.location };
  }
  if ((m.task === "teach" || m.task === "learn")) {
    if (!m.other?.isValid) { m.task = null; return; }
    const ol = m.other.location;
    if (dist2(ol, loc) > m.reach) m.goto = { ...ol };
  }

  const tgt = m.task === "hunt" ? m.animal.location : m.task === "teach" || m.task === "learn" ? m.other.location : m.target || m.goto;
  const arrived = !tgt || (dist2(loc, tgt) <= (m.reach || 2) && Math.abs((tgt.y ?? loc.y) - loc.y) <= 8);
  if (!arrived) {
    if (!m.goto) m.goto = m.task === "build" && S.project ? standPointNear(S.project, loc, m.standR || 4) : { x: tgt.x + 0.5, y: tgt.y, z: tgt.z + 0.5 };
    return;
  }
  m.goto = null;
  if (m.task === "wander" || m.task === "rest") { if (m.task === "wander" || !ctxNight) m.task = null; return; }

  const skill = { wood: "wood", mine: "mine", build: "build", hunt: "hunt", forage: "farm", farm: "farm", teach: "lore", learn: "lore", explore: "lore" }[m.task];
  m.work += dt * workRate(s, skill);
  if (m.task === "hunt" && m.work >= m.cost) {
    m.work = 0;
    try {
      m.animal.applyDamage(3 + lvl(s.skills.hunt) + lvl(s.skills.combat));
      const hp = m.animal.getComponent("minecraft:health");
      if (!m.animal.isValid || !hp || hp.currentValue <= 0) throw 0;
    } catch {
      S.food += 4 + fl(lvl(s.skills.hunt) / 2);
      gainXp(e, s, "hunt", 6);
      think(s, "hunt", "Добыча есть. Деревня будет сыта.");
      m.task = null;
    }
    return;
  }
  if (m.work < m.cost) return;

  switch (m.task) {
    case "wood": {
      const t = m.target; let n = 0;
      for (let y = t.y; y <= t.top; y++) if (isLog(tid(dim, t.x, y, t.z))) { setB(dim, t.x, y, t.z, "minecraft:air"); n++; }
      if (n) {
        S.wood += n * 4;
        gainXp(e, s, "wood", 3 * n);
        const below = tid(dim, t.x, t.y - 1, t.z);
        if ((below === "minecraft:dirt" || below === "minecraft:grass_block") && Math.random() < 0.4 + s.traits.kind * 0.5) {
          setB(dim, t.x, t.y, t.z, "minecraft:oak_sapling");
          think(s, "wood", "Посадил новое деревце взамен срубленного.");
        }
      }
      break;
    }
    case "mine": {
      const b = m.target;
      const id = tid(dim, b.x, b.y, b.z);
      if (id && !isAir(id)) {
        setB(dim, b.x, b.y, b.z, "minecraft:air");
        if (S.quarry) S.quarry.i++;
        if (STONE_RE.test(id)) S.stone += 2;
        if (id.includes("_ore")) {
          S.stone += 1; S.knowledge += 8;
          const ore = id.replace("minecraft:", "").replace("deepslate_", "");
          if (!S.foundOres.includes(ore)) { S.foundOres.push(ore); chronicle(`${s.name}: впервые найдена руда ${ore}.`, true); remember(s, `Я нашёл руду: ${ore}!`); }
        }
        gainXp(e, s, "mine", 3);
      }
      break;
    }
    case "build": {
      const p = S.project;
      if (!p) break;
      const b = nextPlanBlock(dim, p);
      if (b === "done") { finishProject(); remember(s, "Мы закончили стройку!"); break; }
      if (!b) break;
      const res = costOf(b.id);
      if (res && S[res] < 1) { think(s, "noMat"); break; }
      // несколько блоков за раз, если строитель опытный и время ускорено
      let placed = 0;
      const batch = clamp(fl(m.work / m.cost), 1, 12);
      let cur = b;
      while (cur && cur !== "done" && placed < batch) {
        const r2 = costOf(cur.id);
        if (r2 && S[r2] < 1) break;
        if (!placePlanBlock(dim, cur)) break;
        if (r2) S[r2] -= 1;
        p.i++; placed++;
        cur = nextPlanBlock(dim, p);
      }
      if (cur === "done") { finishProject(); remember(s, "Мы закончили стройку!"); }
      gainXp(e, s, "build", 1.2 * placed);
      // не застрять в стене
      const here = tid(dim, loc.x, loc.y, loc.z);
      if (here && !passable(here)) { const y = groundY(dim, loc.x, loc.z, loc.y + 6, false); if (y != null) e.teleport({ x: loc.x, y: y + 1, z: loc.z }); }
      m.work = 0; m.time = 0;
      if (S.project && Math.random() < 0.85) { m.task = "build"; const nb = nextPlanBlock(dim, S.project); if (nb && nb !== "done") { m.target = nb; return; } }
      break;
    }
    case "forage": {
      const g = m.target;
      const id = tid(dim, g.x, g.y, g.z);
      if (id === "minecraft:grass_block") { S.food += 0.6; gainXp(e, s, "farm", 0.8); }
      else if (id && !isAir(id) && !id.endsWith("_block")) {
        if (id.includes("sweet_berry")) S.food += 2; else S.food += 1;
        setB(dim, g.x, g.y, g.z, "minecraft:air");
        gainXp(e, s, "farm", 1.5);
      }
      break;
    }
    case "farm": {
      const f = m.target;
      let ripe = 0;
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (!dx && !dz) continue;
        const b = getB(dim, f.x + dx, f.y + 1, f.z + dz);
        if (!b) continue;
        try {
          if (b.typeId !== "minecraft:wheat") { if (tid(dim, f.x + dx, f.y, f.z + dz) === "minecraft:farmland" && isAir(b.typeId)) b.setType("minecraft:wheat"); continue; }
          const g = b.permutation.getState("growth") ?? 0;
          if (g >= 7) { ripe++; b.setPermutation(b.permutation.withState("growth", 0)); }
          else b.setPermutation(b.permutation.withState("growth", Math.min(7, g + 1 + fl(lvl(s.skills.farm) / 3))));
        } catch { }
      }
      S.food += 2 + ripe * 2;
      gainXp(e, s, "farm", 4 + ripe);
      if (ripe) think(s, "farm", `Собрал урожай: ${ripe} снопов пшеницы.`);
      break;
    }
    case "teach":
    case "learn": {
      const os = souls.get(m.other.id);
      if (os) {
        const [teacher, student, se] = m.task === "teach" ? [s, os, m.other] : [os, s, e];
        const best = Object.keys(teacher.skills).sort((a, b) => teacher.skills[b] - teacher.skills[a])[0];
        gainXp(se, student, best, 4 + lvl(teacher.skills[best]) * 2);
        gainXp(e, s, "lore", 3);
        remember(student, `${teacher.name} учил меня: ${SKILLS[best]}.`);
      }
      break;
    }
    case "explore": {
      gainXp(e, s, "lore", 4);
      S.knowledge += 2;
      const id = tid(dim, loc.x, loc.y - 1, loc.z) || "";
      think(s, "explore", `Я видел далёкие земли (${id.replace("minecraft:", "")}).`);
      remember(s, "Я побывал далеко от дома.");
      break;
    }
  }
  m.task = null;
}
let ctxNight = false;

// ---------------------------------------------------------------------
//  Рождение и жизненный цикл
// ---------------------------------------------------------------------
function spawnChild(parents, pe) {
  const dim = overworld();
  const ps = parents.map((p) => p[1]);
  const traits = {};
  for (const t of ["cur", "brave", "dil", "kind"]) traits[t] = clamp(ps.reduce((a, s) => a + s.traits[t], 0) / ps.length + rnd(-0.25, 0.25), 0, 1);
  const skills = {};
  for (const k of Object.keys(SKILLS)) skills[k] = ps.reduce((a, s) => a + (s.skills[k] || 0), 0) / ps.length * 0.35;
  const gen = Math.max(...ps.map((s) => s.gen)) + 1;
  const s = newSoul(gen, ps.map((p) => p.name), traits, skills);
  const l = pe.location;
  let e;
  try { e = dim.spawnEntity(SOUL, { x: l.x + rnd(-1, 1), y: l.y + 0.5, z: l.z + rnd(-1, 1) }); } catch { return; }
  saveSoul(e, s);
  souls.set(e.id, s); names.set(e.id, s.name);
  S.births++;
  const who = ps.length > 1 ? `${ps[0].name} и ${ps[1].name}` : ps[0].name;
  chronicle(`Родилась душа ${s.name}, дитя ${who} (поколение ${gen}).`, S.births % 5 === 1);
  for (const p of parents) { p[1].repro = p[1].age; remember(p[1], `У меня родилась душа-дитя ${s.name}.`); }
  try { dim.spawnParticle("minecraft:totem_particle", { x: l.x, y: l.y + 1, z: l.z }); } catch { }
}

function setStage(e, s, st, silent = false) {
  s.stage = st;
  try { e.triggerEvent(STAGE_EVENTS[st]); } catch { }
  if (silent) return;
  const msg = ["", "Я научился ходить по этому миру!", "Я стал взрослым. Теперь я могу строить и защищать.", "Я стал старейшиной. Моё знание — для всех."][st];
  if (msg) { remember(s, msg); think(s, "wander", msg); }
  if (st === 3) chronicle(`${s.name} — теперь старейшина.`);
}

// ---------------------------------------------------------------------
//  Главный цикл
// ---------------------------------------------------------------------
let loopN = 0;
function mainLoop() {
  if (!S) loadS();
  loopN++;
  const dim = overworld();
  const ents = dim.getEntities({ type: SOUL });
  const sp = S.speed;
  const dt = sp;
  // «физическое» время: голод, старение и рождения. При сильном ускорении оно
  // растёт медленнее, чем обучение, чтобы души успевали строить и кормиться.
  const phys = sp <= 20 ? sp : 20 + (sp - 20) * 0.15;
  const list = ents.map((e) => [e, getSoul(e)]);
  const pop = list.length;

  // небо
  if (S.sky && sp > 1) { try { world.setTimeOfDay((world.getTimeOfDay() + LOOP * (Math.min(sp, 20) - 1)) % 24000); } catch { } }
  const tod = world.getTimeOfDay();
  ctxNight = tod > 13000 && tod < 23000;

  if (sp > 0 && S.founded) {
    S.simTime += phys;
    const newDay = fl(S.simTime / DAY);
    if (newDay > S.day) {
      for (let d = S.day; d < newDay; d++) {
        const eaters = list.filter(([, s]) => s.stage > 0).length;
        S.food -= eaters * 0.5;
      }
      S.day = newDay;
      if (S.food < 0) {
        S.food = 0;
        // голод не убивает, но ослабляет и останавливает рост поселения
        for (const [e, s] of list) {
          think(s, "hungry");
          try { const hp = e.getComponent("minecraft:health"); if (s.stage > 0 && hp.currentValue > hp.effectiveMax / 2) e.applyDamage(1); } catch { }
        }
      }
    }
    // эпохи
    while (S.era < ERAS.length - 1 && S.knowledge >= ERAS[S.era + 1].need) {
      S.era++;
      chronicle(`Наступила новая эпоха: ${ERAS[S.era].name}!`, true);
      try { for (const pl of world.getAllPlayers()) pl.playSound("random.totem"); } catch { }
    }
    chooseProject(pop);
  }

  const ctx = {
    night: ctxNight, pop, list,
    houses: S.buildings.filter((b) => b.type === "house"),
    children: list.filter(([, s]) => s.stage === 1).length,
    builders: [...minds.values()].filter((m) => m.task === "build").length,
  };

  // рождение
  if (sp > 0 && pop < MAX_POP && pop < 2 + ctx.houses.length * 3 && S.food >= 6) {
    const adults = list.filter(([, s]) => s.stage >= 2 && s.age - (s.repro || 0) > 600);
    if (adults.length) {
      const a = pick(adults);
      const partner = adults.find((x) => x !== a && dist3(x[0].location, a[0].location) < 30);
      if (Math.random() < 0.02 * phys) { S.food -= 4; spawnChild(partner ? [a, partner] : [a], a[0]); }
    }
  }

  for (const [e, s] of list) {
    if (!e.isValid) continue;
    let m = minds.get(e.id);
    if (!m) { m = { free: undefined }; minds.set(e.id, m); setStage(e, s, s.stage, true); }

    if (sp > 0) {
      s.age += phys;
      // рост
      let target = 0;
      const boost = 1 + Object.values(s.skills).reduce((a, b) => a + b, 0) / 400;
      for (let i = 0; i < STAGE_AGE.length; i++) if (s.age * boost >= STAGE_AGE[i]) target = i;
      if (target > s.stage) setStage(e, s, target);
      // старость
      if (s.stage === 3 && s.age > ELDER_DEATH_AGE && pop >= 4 && Math.random() < 0.0005 * Math.min(phys, 20)) {
        const total = Object.values(s.skills).reduce((a, b) => a + b, 0);
        S.knowledge += total * 0.3;
        chronicle(`Старейшина ${s.name} ушёл в свет, оставив знания потомкам.`, true);
        names.delete(e.id);
        souls.delete(e.id); minds.delete(e.id);
        S.deaths++;
        try { dim.spawnParticle("minecraft:totem_particle", e.location); } catch { }
        try { e.remove(); } catch { }
        continue;
      }
      // лечение
      if (S.food > 0 && loopN % 8 === 0) {
        try { const hp = e.getComponent("minecraft:health"); if (hp && hp.currentValue < hp.effectiveMax) hp.setCurrentValue(Math.min(hp.effectiveMax, hp.currentValue + 1)); } catch { }
      }
      // сила от боевого опыта
      if (s.stage >= 2 && loopN % 20 === 0) {
        const cl = lvl(s.skills.combat);
        if (cl >= 2) try { e.addEffect("strength", 260, { amplifier: Math.min(3, fl(cl / 3)), showParticles: false }); } catch { }
      }

      // защита
      const mon = s.stage >= 1 ? monsterNear(dim, e.location, s.stage >= 2 ? 10 : 8) : undefined;
      if (mon && s.stage >= 2 && (s.traits.brave > 0.25 || s.stage === 3)) {
        if (m.task !== "defend") { m.task = "defend"; m.goto = null; think(s, "defend"); }
        setFree(e, m, true);
      } else if (mon && s.stage === 1) {
        if (m.task !== "hide") { m.task = "hide"; m.goto = S.center ? { ...S.center } : null; m.reach = 2; think(s, "hide"); }
        setFree(e, m, false);
      } else {
        if (m.task === "defend" || m.task === "hide") m.task = null;
        if (!m.task) chooseTask(e, s, m, ctx);
        setFree(e, m, false);
        if (m.task) doTask(e, s, m, dt);
      }
    } else {
      setFree(e, m, true);
      m.goto = null;
    }

    // имя и мысли над головой
    const tag = S.showThoughts ? `§f${s.name} §7[${STAGES[s.stage]}]\n§b«${s.thought}»` : `§f${s.name}`;
    if (e.nameTag !== tag) try { e.nameTag = tag; } catch { }
    if (loopN % 4 === 0) saveSoul(e, s);
  }
  if (loopN % 4 === 0) saveS();
}

// движение — чаще, чем мышление
function moveLoop() {
  if (!S || S.speed === 0) return;
  for (const e of overworld().getEntities({ type: SOUL })) {
    const m = minds.get(e.id);
    if (m && m.goto && m.task !== "defend") try { moveStep(e, m); } catch { }
  }
}

// ---------------------------------------------------------------------
//  События мира
// ---------------------------------------------------------------------
world.afterEvents.entityDie.subscribe((ev) => {
  const d = ev.deadEntity;
  if (!S) return;
  if (d.typeId === SOUL) {
    const name = names.get(d.id) || "Безымянная душа";
    S.deaths++;
    const killer = ev.damageSource?.damagingEntity;
    const by = killer ? (killer.typeId === "minecraft:player" ? ` от руки ${killer.name}` : ` (${killer.typeId.replace("minecraft:", "")})`) : "";
    chronicle(`Душа ${name} погибла${by}.`, true);
    souls.delete(d.id); minds.delete(d.id); names.delete(d.id);
    return;
  }
  const killer = ev.damageSource?.damagingEntity;
  if (killer?.typeId === SOUL && killer.isValid) {
    const s = souls.get(killer.id);
    if (s) { gainXp(killer, s, "combat", 8); remember(s, `Я победил ${d.typeId.replace("minecraft:", "")}.`); think(s, "defend", "Угроза устранена. Деревня в безопасности."); }
  }
});
world.afterEvents.entityHurt.subscribe((ev) => {
  const a = ev.damageSource?.damagingEntity;
  if (a?.typeId === SOUL && a.isValid) { const s = souls.get(a.id); if (s) gainXp(a, s, "combat", 1); }
});

// Кристалл
world.afterEvents.itemUse.subscribe((ev) => {
  if (ev.itemStack?.typeId !== CRYSTAL) return;
  const p = ev.source;
  system.run(() => {
    if (!S) loadS();
    let looked;
    try { looked = p.getEntitiesFromViewDirection({ maxDistance: 10 }).map((h) => h.entity).find((x) => x.typeId === SOUL); } catch { }
    if (looked) soulMenu(p, looked); else mainMenu(p);
  });
});
world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  if (p.hasTag("fl_crystal")) return;
  try {
    p.getComponent("minecraft:inventory").container.addItem(new ItemStack(CRYSTAL, 1));
    p.addTag("fl_crystal");
    p.sendMessage("§bТы получил §fКристалл Наблюдателя§b. Используй его, чтобы управлять временем и читать мысли душ. Яйцо «Зерно души» — в творческом инвентаре.");
  } catch { }
});

// ---------------------------------------------------------------------
//  Меню Кристалла Наблюдателя
// ---------------------------------------------------------------------
const bar = (v, max = 10) => { const n = clamp(v, 0, max); return "§a" + "■".repeat(n) + "§8" + "■".repeat(max - n) + "§r"; };
const traitTxt = (t) => [
  t.cur > 0.66 ? "любознательный" : t.cur < 0.33 ? "спокойный" : null,
  t.brave > 0.66 ? "храбрый" : t.brave < 0.33 ? "осторожный" : null,
  t.dil > 0.66 ? "трудолюбивый" : t.dil < 0.33 ? "мечтательный" : null,
  t.kind > 0.66 ? "добрый" : t.kind < 0.33 ? "суровый" : null,
].filter(Boolean).join(", ") || "уравновешенный";
const TASKN = { wood: "рубит деревья", mine: "копает карьер", build: "строит", hunt: "охотится", forage: "собирает еду", farm: "работает на ферме", teach: "учит детей", learn: "учится", explore: "исследует мир", wander: "гуляет", rest: "отдыхает", defend: "сражается", hide: "прячется" };

async function show(player, form) {
  try { const r = await form.show(player); return r.canceled ? null : r.selection; } catch { return null; }
}

async function mainMenu(player) {
  if (!S) loadS();
  const pop = overworld().getEntities({ type: SOUL }).length;
  const f = new ActionFormData()
    .title("§1Кристалл Наблюдателя")
    .body(S.founded
      ? `§l${ERAS[S.era].name}§r\nДуш: §b${pop}§r   День: §e${S.day}§r   Время: §d${S.speed === 0 ? "пауза" : "×" + S.speed}`
      : "Цивилизация ещё не началась.\nПосади первое зерно души!")
    .button(`Скорость времени §8(${S.speed === 0 ? "пауза" : "×" + S.speed})`)
    .button("Мысли душ")
    .button("Поселение")
    .button("Летопись")
    .button(`Мысли над головой: ${S.showThoughts ? "§aвкл" : "§cвыкл"}`)
    .button("Посадить зерно души")
    .button("Перенести центр сюда");
  const sel = await show(player, f);
  if (sel === 0) return timeMenu(player);
  if (sel === 1) return listMenu(player);
  if (sel === 2) return settlementMenu(player);
  if (sel === 3) return chronicleMenu(player);
  if (sel === 4) { S.showThoughts = !S.showThoughts; saveS(); return mainMenu(player); }
  if (sel === 5) {
    if (pop >= MAX_POP) { player.sendMessage("§cДуш слишком много (максимум " + MAX_POP + ")."); return; }
    const v = player.getViewDirection(), l = player.location;
    try { overworld().spawnEntity(SOUL, { x: l.x + v.x * 2, y: l.y + 0.5, z: l.z + v.z * 2 }); } catch { }
    return;
  }
  if (sel === 6) {
    const l = player.location;
    if (!S.founded) { player.sendMessage("§eСначала посади зерно души."); return; }
    S.center = { x: fl(l.x), y: fl(l.y) - 1, z: fl(l.z) }; S.cells = []; S.quarry = null; S.project = null;
    chronicle("Наблюдатель указал душам новое место для поселения.", true);
    saveS();
  }
}

async function timeMenu(player) {
  const f = new ActionFormData().title("§1Течение времени")
    .body("Ускорение заставляет души быстрее расти, учиться, строить и рождать потомков.\n§7Текущее: " + (S.speed === 0 ? "пауза" : "×" + S.speed));
  for (const s of SPEEDS) f.button(s === 0 ? "§cПауза" : (s === S.speed ? "§2> " : "") + "×" + s + (s === 100 ? " §8(очень быстро)" : ""));
  f.button(`Небо ускоряется вместе со временем: ${S.sky ? "§aда" : "§cнет"}`);
  f.button("Назад");
  const sel = await show(player, f);
  if (sel === null) return;
  if (sel < SPEEDS.length) {
    S.speed = SPEEDS[sel]; saveS();
    player.sendMessage(S.speed === 0 ? "§eВремя душ остановлено." : `§bВремя душ течёт со скоростью ×${S.speed}.`);
    return;
  }
  if (sel === SPEEDS.length) { S.sky = !S.sky; saveS(); return timeMenu(player); }
  return mainMenu(player);
}

async function listMenu(player) {
  const ents = overworld().getEntities({ type: SOUL, location: player.location, maxDistance: 200 });
  ents.sort((a, b) => dist3(a.location, player.location) - dist3(b.location, player.location));
  const shown = ents.slice(0, 30);
  const f = new ActionFormData().title("§1Мысли душ").body(shown.length ? "Выбери душу, чтобы заглянуть в её разум:" : "Рядом нет душ.");
  for (const e of shown) {
    const s = getSoul(e), m = minds.get(e.id);
    f.button(`§l${s.name}§r §8[${STAGES[s.stage]}, пок. ${s.gen}]\n§1${TASKN[m?.task] || "думает"}`);
  }
  f.button("Назад");
  const sel = await show(player, f);
  if (sel === null) return;
  if (sel < shown.length) return soulMenu(player, shown[sel], true);
  return mainMenu(player);
}

async function soulMenu(player, e, fromList = false) {
  if (!e?.isValid) return;
  const s = getSoul(e), m = minds.get(e.id);
  let hp = "?";
  try { const h = e.getComponent("minecraft:health"); hp = `${Math.round(h.currentValue)}/${h.effectiveMax}`; } catch { }
  const sk = Object.entries(SKILLS).map(([k, n]) => `${n}: ${bar(lvl(s.skills[k]))} §7${lvl(s.skills[k])}`).join("\n");
  const body =
    `§l${s.name}§r — ${STAGES[s.stage]}, поколение ${s.gen}\n` +
    `Возраст: ${fl(s.age / DAY)} дн.   Здоровье: ${hp}\n` +
    `Характер: §e${traitTxt(s.traits)}§r\n` +
    (s.parents.length ? `Родители: ${s.parents.join(", ")}\n` : "§7Перворождённая душа§r\n") +
    `Сейчас: §b${TASKN[m?.task] || "думает"}§r\n\n` +
    `§dМысль: «${s.thought}»§r\n\n§lНавыки§r\n${sk}\n\n§lВоспоминания§r\n` +
    (s.mem.length ? s.mem.slice().reverse().join("\n") : "§7пока пусто");
  const f = new ActionFormData().title(`§1Разум: ${s.name}`).body(body).button("Обновить").button("Позвать ко мне").button("Назад");
  const sel = await show(player, f);
  if (sel === 0) return soulMenu(player, e, fromList);
  if (sel === 1) {
    if (m) { m.task = "wander"; m.goto = { ...player.location }; m.reach = 2; think(s, "wander", "Наблюдатель зовёт меня!"); }
    return;
  }
  if (sel === 2) return fromList ? listMenu(player) : mainMenu(player);
}

async function settlementMenu(player) {
  const ents = overworld().getEntities({ type: SOUL });
  const st = [0, 0, 0, 0];
  for (const e of ents) st[getSoul(e).stage]++;
  const cnt = (t) => S.buildings.filter((b) => b.type === t).length;
  const next = ERAS[S.era + 1];
  const p = S.project;
  let prog = "";
  if (p) { const total = planOf(p).length; prog = `\nСтройка: §e${BNAMES[p.type]}§r ${fl(p.i / total * 100)}%`; }
  const body =
    `§l${ERAS[S.era].name}§r\n` +
    (next ? `До «${next.name}»: ${bar(fl(S.knowledge / next.need * 10))} ${fl(S.knowledge)}/${next.need}\n` : "§6Высшая эпоха достигнута!\n") +
    `\n§lНаселение:§r ${ents.length}  (зёрен ${st[0]}, детей ${st[1]}, взрослых ${st[2]}, старейшин ${st[3]})\n` +
    `Родилось: ${S.births}   Погибло/ушло: ${S.deaths}\n` +
    `\n§lЗапасы:§r дерево §6${fl(S.wood)}§r, камень §7${fl(S.stone)}§r, еда §a${fl(S.food)}§r\n` +
    `\n§lПостройки:§r домов ${cnt("house")}, ферм ${cnt("farm")}, башен ${cnt("tower") + cnt("soul_tower")}` + prog +
    (S.foundOres.length ? `\nНайдено руд: ${S.foundOres.join(", ")}` : "") +
    `\n§lДень:§r ${S.day}`;
  const sel = await show(player, new ActionFormData().title("§1Поселение").body(body).button("Назад"));
  if (sel === 0) return mainMenu(player);
}

async function chronicleMenu(player) {
  const body = S.chronicle.length ? S.chronicle.slice().reverse().map((c) => `§8д.${c.d}§r ${c.t}`).join("\n") : "Летопись пуста.";
  const sel = await show(player, new ActionFormData().title("§1Летопись").body(body).button("Назад"));
  if (sel === 0) return mainMenu(player);
}

// Подсказка внизу экрана, пока кристалл в руке
function hudLoop() {
  if (!S || !S.founded) return;
  for (const p of world.getAllPlayers()) {
    try {
      const it = p.getComponent("minecraft:inventory").container.getItem(p.selectedSlotIndex);
      if (it?.typeId !== CRYSTAL) continue;
      p.onScreenDisplay.setActionBar(`§b${ERAS[S.era].name} §f| Души: ${souls.size} | §6Дерево ${fl(S.wood)} §7Камень ${fl(S.stone)} §aЕда ${fl(S.food)} §f| §d${S.speed === 0 ? "пауза" : "×" + S.speed}`);
    } catch { }
  }
}

// ---------------------------------------------------------------------
system.runInterval(() => { try { mainLoop(); } catch (e) { console.warn("fl loop: " + e + "\n" + e.stack); } }, LOOP);
system.runInterval(() => { try { moveLoop(); } catch { } }, 2);
system.runInterval(hudLoop, 20);
