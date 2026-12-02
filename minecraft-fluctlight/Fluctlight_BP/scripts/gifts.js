// =====================================================================
//  Подарки. Таблица: предмет → категория → эффект (и от какого свойства
//  характера он зависит). Любимый цветок у каждого свой (от рождения)
//  и действует сильнее всего. Одно и то же по кругу надоедает: повторы
//  теряют силу (память о подарке — около четверти года).
//  Жена — такой же человек: её отношение к Вождю тоже растёт от подарков,
//  но обиженная принимает их холоднее, а вину подарком не купить.
// =====================================================================
import { M, GOD_ID } from "./soul.js";
import { rel, bump, FLOWERS, FLOWER_RU, favFlower } from "./relations.js";

const pick = (a) => a[Math.floor(Math.random() * a.length)];

// Русские названия для меню (по умолчанию — id без префикса)
export const GIFT_RU = {
  dandelion: "одуванчик", poppy: "мак", cornflower: "василёк", red_tulip: "красный тюльпан", orange_tulip: "оранжевый тюльпан", pink_tulip: "розовый тюльпан", white_tulip: "белый тюльпан",
  oxeye_daisy: "ромашка", azure_bluet: "хаустония", allium: "аллиум", blue_orchid: "синяя орхидея", lily_of_the_valley: "ландыш", sunflower: "подсолнух", rose_bush: "розы", peony: "пион", lilac: "сирень",
  diamond: "алмаз", emerald: "изумруд", gold_ingot: "золотой слиток", gold_nugget: "золотой самородок", amethyst_shard: "аметист", lapis_lazuli: "лазурит", quartz: "кварц", heart_of_the_sea: "сердце моря", netherite_ingot: "незеритовый слиток",
  beef: "сырая говядина", cooked_beef: "стейк", porkchop: "сырая свинина", cooked_porkchop: "жареная свинина", chicken: "сырая курица", cooked_chicken: "жареная курица", mutton: "сырая баранина", cooked_mutton: "жареная баранина", rabbit: "крольчатина", cooked_rabbit: "жареный кролик",
  cod: "треска", salmon: "лосось", cooked_cod: "жареная треска", cooked_salmon: "жареный лосось", bread: "хлеб", apple: "яблоко", golden_apple: "золотое яблоко", carrot: "морковь", potato: "картофель", baked_potato: "печёный картофель", beetroot: "свёкла", mushroom_stew: "грибное рагу",
  sweet_berries: "сладкие ягоды", glow_berries: "светящиеся ягоды", melon_slice: "долька арбуза", honey_bottle: "бутылка мёда", cake: "торт", cookie: "печенье", pumpkin_pie: "тыквенный пирог", herbal_tea: "травяной отвар",
  feather: "перо", nautilus_shell: "раковина наутилуса", prismarine_shard: "призмариновый осколок", prismarine_crystals: "призмариновые кристаллы", turtle_scute: "щиток черепахи", leather: "кожа", rabbit_hide: "кроличья шкурка", string: "нитки", ink_sac: "мешочек с чернилами", shield: "щит",
};
const COLOR_RU = { white: "белая", orange: "оранжевая", magenta: "пурпурная", light_blue: "голубая", yellow: "жёлтая", lime: "лаймовая", pink: "розовая", gray: "серая", light_gray: "светло-серая", cyan: "бирюзовая", purple: "фиолетовая", blue: "синяя", brown: "коричневая", green: "зелёная", red: "красная", black: "чёрная" };
const COLOR_RU_M = { white: "белый", orange: "оранжевый", magenta: "пурпурный", light_blue: "голубой", yellow: "жёлтый", lime: "лаймовый", pink: "розовый", gray: "серый", light_gray: "светло-серый", cyan: "бирюзовый", purple: "фиолетовый", blue: "синий", brown: "коричневый", green: "зелёный", red: "красный", black: "чёрный" };
export function giftName(typeId) {
  const n = String(typeId).replace("minecraft:", "").replace("fl:", "");
  if (GIFT_RU[n]) return GIFT_RU[n];
  const m = /^(.+)_(wool|dye)$/.exec(n);
  if (m && COLOR_RU[m[1]]) return m[2] === "wool" ? `шерсть (${COLOR_RU[m[1]]})` : `краситель (${COLOR_RU_M[m[1]]})`;
  const a = /^(leather|chainmail|iron|golden|diamond)_(helmet|chestplate|leggings|boots)$/.exec(n);
  if (a) return { helmet: "шлем", chestplate: "нагрудник", leggings: "поножи", boots: "сапоги" }[a[2]] + " (" + { leather: "кожа", chainmail: "кольчуга", iron: "железо", golden: "золото", diamond: "алмаз" }[a[1]] + ")";
  return n.replace(/_/g, " ");
}

// категория: re/test — по id предмета; g — чей признак усиливает подарок; e — эффект {f,t,l,r}
export const GIFT_CATS = [
  { id: "flower", ru: "цветы", g: "emp", e: { l: 3, f: 2, r: -3 }, test: (n) => FLOWERS.includes(n), note: "любимый цветок у каждого свой — он действует сильнее всего" },
  { id: "jewel", ru: "драгоценности", g: "lib", e: { l: 4, f: 3, t: 2, r: -6 }, re: /^(diamond|emerald|gold_ingot|gold_nugget|amethyst_shard|lapis_lazuli|quartz|heart_of_the_sea|netherite_ingot)$/, note: "алмаз, изумруд, золото, аметист, лазурит, кварц, сердце моря" },
  { id: "sweet", ru: "сладости", g: "soc", e: { l: 3, f: 3, r: -2 }, re: /^(honey_bottle|cake|cookie|pumpkin_pie|sweet_berries|glow_berries|melon_slice)$/, note: "торт, печенье, мёд, ягоды, пирог, арбуз" },
  { id: "food", ru: "еда", g: null, e: { f: 2, t: 2 }, re: /^(cooked_)?(beef|porkchop|chicken|mutton|rabbit|cod|salmon)$|^(bread|apple|golden_apple|carrot|potato|baked_potato|beetroot|mushroom_stew|herbal_tea)$/, note: "мясо, рыба, хлеб, яблоки, овощи — особенно когда голодна" },
  { id: "cozy", ru: "шерсть и красители", g: "att", e: { f: 2, t: 2, l: 1, r: -2 }, re: /^(.+)_(wool|dye)$/, note: "шерсть и красители всех цветов — на одежду и уют" },
  { id: "hide", ru: "кожа и нитки", g: "dil", e: { f: 2, t: 3, r: -2 }, re: /^(leather|rabbit_hide|string|ink_sac)$/, note: "кожа, кроличьи шкурки, нитки" },
  { id: "trinket", ru: "безделушки", g: "cur", e: { l: 3, f: 3, r: -2 }, re: /^(feather|nautilus_shell|prismarine_shard|prismarine_crystals|turtle_scute)$/, note: "перья, ракушки, призмарин, щитки черепахи" },
  { id: "armor", ru: "броня", g: "att", e: { t: 5, l: 2, f: 2, r: -4 }, re: /^((leather|chainmail|iron|golden|diamond)_(helmet|chestplate|leggings|boots)|shield)$/, note: "кожаная, железная, золотая, алмазная — забота о защите" },
];
export function giftCat(typeId) {
  const n = String(typeId).replace("minecraft:", "").replace("fl:", "");
  for (const c of GIFT_CATS) if (c.test ? c.test(n) : c.re.test(n)) return c;
  return null;
}
export function giftHelp() {
  return "§lЧто можно подарить§r (возьми предмет в руку → «Подарить»):\n" + GIFT_CATS.map((c) => `§6${c.ru}§r — ${c.note}`).join("\n") +
    "\n\n§7Один и тот же подарок по кругу надоедает. Обиженная женщина принимает подарки холоднее: они смягчают сердце, но прощения не покупают.";
}

const gs = (s, id) => {
  s.giftHist = s.giftHist || {};
  const h = s.giftHist[id] || (s.giftHist[id] = { n: 0, y: M.year });
  h.n *= Math.pow(0.5, Math.max(0, M.year - h.y) / 0.25); h.y = M.year;
  return h;
};
const tidyHist = (s) => { const k = Object.keys(s.giftHist); if (k.length > 30) for (const x of k.sort((a, b) => s.giftHist[a].y - s.giftHist[b].y).slice(0, k.length - 30)) delete s.giftHist[x]; };

// Реплики. GL — обычные люди, GLW — жена (любящая / обиженная)
const GL = {
  flower: { fav: ["Это же мой любимый — {x}! Как ты узнал?", "{X}... мой любимый! Ты запомнил.", "Мой цветок! Ты и правда меня знаешь."], ok: ["Цветок... спасибо.", "Красиво пахнет. Спасибо тебе.", "Какой славный цветок. Поставлю у постели."], bad: ["Цветок. Ну... спасибо.", "Положу куда-нибудь."] },
  jewel: { ok: ["Как красиво блестит! Это мне?", "Ох... это же настоящее сокровище. Спасибо.", "Блестит, как звёздочка. Я буду беречь."], bad: ["Блестяшка. Что ж, возьму.", "Красиво. Но этим сердце не купишь."] },
  sweet: { ok: ["Ммм, сладкое! Ты балуешь меня.", "Давно не ела ничего вкуснее. Спасибо!", "Поделимся? Хотя нет, всё моё."], bad: ["Сладкое... ну, спасибо.", "Съем потом."] },
  food: { hungry: ["Еда! Ты так заботишься обо мне.", "Как раз вовремя, я очень проголодалась.", "Спасибо, я уже живот поджимала."], full: ["Спасибо, оставлю на потом.", "Я не голодна, но возьму — запас не повредит.", "Приберегу, пригодится."], bad: ["Поем. Спасибо.", "Хорошо, возьму."] },
  cozy: { ok: ["Мягкая! Из неё выйдет что-нибудь тёплое.", "Какой славный цвет. Придумаю, что с ней сделать.", "Шерсть! Теперь будет из чего шить."], bad: ["Пригодится в хозяйстве.", "Хм, возьму."] },
  hide: { ok: ["Хорошая кожа. Пригодится на одежду.", "Спасибо, это нужная вещь.", "Из этого выйдут и обувь, и ремни."], bad: ["Положу к запасам.", "Ладно, пригодится."] },
  trinket: { ok: ["Какая необычная вещица! Оставлю на память.", "Ох, я такого ещё не видела. Спасибо!", "Повешу над постелью — будет красиво."], bad: ["Безделушка... Ну, спасибо.", "Положу куда-нибудь."] },
  armor: { ok: ["Ты думаешь о моей защите... Спасибо.", "Теперь мне не так страшно ночью.", "Хорошая вещь. Мне спокойнее, что ты обо мне заботишься."], bad: ["Что ж, пригодится.", "Хорошо. Возьму."] },
};
const GLW = {
  flower: { fav: ["Мой любимый... Ты помнишь, {x}. Иди сюда, родной.", "Ох, {x}! Ты же знаешь, как я их люблю. Обними меня.", "Ты помнишь, какой цветок мой любимый... я таю, милый."], ok: ["Цветок! Для меня? Ты у меня самый лучший.", "Спасибо, любимый. Поставлю у нашей постели.", "Ты опять меня балуешь, родной."], bad: ["Цветы. Ты думаешь, цветов хватит?", "Положи вон там. Я пока не готова улыбаться.", "Ты так просто хочешь всё исправить?"] },
  jewel: { ok: ["Любимый, он же сияет, как твои глаза! Спасибо.", "Не стоило... но как же красиво! Надену сегодня же.", "Ты меня избаловал, родной. Я буду беречь."], bad: ["Блестит. А на сердце холодно, сам знаешь почему.", "Подарком не заменить честность.", "Убери. Я не продаюсь за камушки."] },
  sweet: { ok: ["Сладкое! Откуси первым, любимый.", "Ты помнишь, что я люблю? Спасибо, милый.", "Давай разделим, родной?"], bad: ["Сладкое не лечит обиду.", "Положи. Потом съем.", "Спасибо... но сладко мне не будет."] },
  food: { hungry: ["Любимый, как ты вовремя! Я так хотела есть.", "Ты обо мне заботишься... Спасибо, родной.", "Какой ты у меня заботливый."], full: ["Спасибо, милый, оставлю на потом — вместе поедим.", "Я пока не голодна, но спасибо, что подумал обо мне.", "Приберегу для нас, родной."], bad: ["Поем. Но это ещё ничего не значит.", "Хорошо, возьму. Хоть голодной не оставишь.", "Еда — это просто еда."] },
  cozy: { ok: ["Из неё я сошью тебе что-нибудь тёплое, родной.", "Какая мягкая! Спасибо, любимый.", "Сделаю нам постель потеплее."], bad: ["В хозяйстве пригодится. И всё.", "Возьму. Разговор у нас ещё впереди."] },
  hide: { ok: ["Хорошая кожа. Сошью тебе ремень, любимый.", "Ты думаешь о нашем хозяйстве. Спасибо, милый.", "Пригодится — сошью обувь детям."], bad: ["Положу к запасам.", "Это хорошая кожа. Но слова мне нужнее."] },
  trinket: { ok: ["Какая прелесть! Повешу над нашей постелью.", "Ох, милый, она такая необычная. Спасибо!", "Оставлю на память о сегодняшнем дне."], bad: ["Безделушка. Мне нужнее честность.", "Положу в сторону."] },
  armor: { ok: ["Ты заботишься о моей безопасности... Люблю тебя.", "Теперь мне ничего не страшно, родной.", "Хорошая вещь. Спасибо, милый."], bad: ["Защита нужна. А от чего защитит меня это — от тебя самого?", "Возьму. Но слов я жду больше, чем подарков."] },
};
const REPEAT = ["Опять то же самое? Спасибо, но я уже привыкла.", "Мило, но такое ты уже дарил совсем недавно.", "Спасибо... Хотя что-нибудь новенькое было бы приятнее."];
const REPEATW = ["Любимый, ты уже дарил такое. Спасибо, но лучше просто побудь со мной.", "Опять то же? Ты меня и так балуешь, родной.", "Милый, главное — не подарки, а ты. Хотя мне приятно."];
const sub = (l, fl) => l.replace(/\{x\}/g, fl || "цветок").replace(/\{X\}/g, ((fl || "цветок")[0] || "").toUpperCase() + (fl || "цветок").slice(1));

// Подарок. Возвращает {say, cat, mult, fav} или null, если предмет не подарок.
export function gift(s, typeId, godId = GOD_ID) {
  const n = String(typeId).replace("minecraft:", "").replace("fl:", "");
  const cat = giftCat(n);
  if (!cat) return null;
  const r = rel(s, godId), g = s.ge, wife = !!s.wife && godId === GOD_ID;
  const fav = cat.id === "flower" && favFlower(s) === n;
  const hi = gs(s, "i:" + n), hc = gs(s, "c:" + cat.id);
  const rep = hi.n + 0.4 * hc.n;
  const mult = 1 / (1 + 1.1 * rep);
  hi.n += 1; hc.n += 1; tidyHist(s);
  let sc = cat.g ? 0.65 + (g[cat.g] ?? 0.5) * 0.7 : 1;
  if (cat.id === "food") sc = s.hunger > 0.25 ? 1.8 : 0.8;
  if (fav) sc *= 2.4;
  const e = {};
  for (const k of Object.keys(cat.e)) e[k] = cat.e[k] > 0 ? cat.e[k] * sc * mult : cat.e[k] * Math.max(0.3, mult) * (wife ? 1.5 : 1);
  if (fav) { e.l = (e.l ?? 0) + 5 * mult; e.f = (e.f ?? 0) + 1.5 * mult; e.r = (e.r ?? 0) - 3 * mult; }
  // обиженная принимает подарок холоднее: вину подарком не сгладить
  const cold = r.r >= 45, kn = wife && s.knowsAffair && !s.knowsAffair.forgiven;
  if (cold) { e.l = (e.l ?? 0) * 0.3; if (e.r) e.r *= kn ? 0.55 : 0.7; }
  if (kn && (s.affairN || 0) > 1) { if (e.r) e.r *= 0.5 + 0.5 / s.affairN; }
  bump(s, godId, e);
  const bank = (wife ? GLW : GL)[cat.id];
  let line;
  if (rep > 0.9 && mult < 0.6) line = pick(wife ? REPEATW : REPEAT);
  else if (cat.id === "flower") line = pick(cold ? bank.bad : fav ? bank.fav : bank.ok);
  else if (cat.id === "food") line = pick(cold ? bank.bad : s.hunger > 0.25 ? bank.hungry : bank.full);
  else line = pick(cold ? bank.bad : bank.ok);
  if (cat.id === "flower") line = sub(line, FLOWER_RU[n]);
  return { say: line, cat: cat.id, mult, fav, item: n };
}
