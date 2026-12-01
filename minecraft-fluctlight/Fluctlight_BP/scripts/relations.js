// =====================================================================
//  Отношения: у каждого человека — своё отношение к каждому знакомому
//  (и к Вождю): дружба, доверие, любовь, обида. Из них складываются
//  статусы, браки, разводы, ссоры. Ничего не задано заранее — всё
//  копится из того, что люди делают друг с другом.
// =====================================================================
import { M, GOD_ID } from "./soul.js";

const clamp = (v) => Math.max(0, Math.min(100, v));
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export function rel(s, id) {
  s.rel = s.rel || {};
  return s.rel[id] || (s.rel[id] = { f: 5, t: 25, l: 0, r: 0 });
}
export function bump(s, id, d) {
  if (!s || id == null || s.wife) return; // жена Вождя — вне всех этих отношений, раз и навсегда
  const r = rel(s, id);
  for (const k of Object.keys(d)) r[k] = clamp((r[k] ?? 0) + d[k]);
  // помним не больше 40 человек: забываются самые безразличные
  const ids = Object.keys(s.rel);
  if (ids.length > 40) {
    const weak = ids.filter((x) => +x !== GOD_ID && +x !== s.spouse).sort((a, b) => w(s.rel[a]) - w(s.rel[b]))[0];
    if (weak) delete s.rel[weak];
  }
}
const w = (r) => r.f + r.l + r.r + Math.abs(r.t - 25);

// со временем чувства остывают к спокойному состоянию
export function decay(s) {
  if (!s.rel) return;
  for (const r of Object.values(s.rel)) {
    r.r = clamp(r.r - 0.6);
    r.f = clamp(r.f - 0.1);
    r.l = clamp(r.l - 0.08);
    r.t += (25 - r.t) * 0.01;
  }
}

export function status(s, id) {
  if (s.wife) return "жена Вождя";
  const r = rel(s, id), married = s.spouse === id;
  if (married) {
    if (r.r > r.l + 25) return "на грани разрыва";
    if (r.r > 40) return "в ссоре";
    if (r.l < 20) return "охлаждение";
    return "супруги";
  }
  if (r.r >= 70) return "вражда";
  if (r.r >= 45) return "неприязнь";
  if (r.l >= 60 && r.t >= 40) return "влюблённые";
  if (r.l >= 30) return "симпатия";
  if (r.f >= 70) return "лучшие друзья";
  if (r.f >= 35) return "друзья";
  return "знакомые";
}

// Тип личности — из генов (для Наблюдателя; сами люди этих слов не знают)
export function personalityType(s) {
  const g = s.ge;
  if ((g.agr ?? 0) > 0.6 && (g.att ?? 0) > 0.6) return "колючая, но преданная";
  if ((g.soc ?? 0) > 0.65 && (g.cur ?? 0) > 0.55) return "весёлая";
  if ((g.emp ?? 0) > 0.65 && (g.att ?? 0) > 0.5) return "заботливая";
  if ((g.cur ?? 0) > 0.65 && (g.dil ?? 0.5) < 0.45) return "мечтательная";
  if ((g.fear ?? 0) > 0.6 && (g.soc ?? 0) < 0.45) return "застенчивая";
  if ((g.agr ?? 0) > 0.55 || (g.fear ?? 0) < 0.25) return "уверенная";
  return "спокойная";
}
export function moodWord(s) {
  if (s.pain > 1 || s.hp < 8) return "страдает";
  if ((s.annoyed ?? 0) > 0) return "раздражена";
  if (s.mood > 0.08) return "радостное";
  if (s.mood < -0.08) return "грустное";
  if (s.hunger > 0.7) return "голодное";
  return "спокойное";
}

// ---------------------------------------------------------------------
//  Свидетели измены: если кто-то видел — супруг может узнать
// ---------------------------------------------------------------------
export function witnessAffair(a, b, souls, notify) {
  const near = (x, y, r) => Math.abs(x.x - y.x) + Math.abs(x.z - y.z) <= r && Math.abs(x.y - y.y) <= 3;
  const betrayed = [a.spouse, b.spouse].filter((id) => id != null && id !== a.id && id !== b.id);
  for (const id of betrayed) {
    const sp = id === GOD_ID ? null : M.souls.get(id);
    const cheater = a.spouse === id ? a : b, lover = cheater === a ? b : a;
    // сам супруг рядом — видел всё
    if (sp && near(sp, cheater, 10)) { discover(sp, cheater, lover, "своими глазами", notify); continue; }
    // кто-то другой видел — может рассказать (зависит от его общительности и сочувствия к обманутому)
    const w = souls.find((o) => o !== a && o !== b && o.age >= 6 && near(o, cheater, 10));
    if (!w) continue;
    bump(w, cheater.id, { t: -10 });
    if (id === GOD_ID) { notify?.(`§7${w.name} видел, как ${cheater.name} была с ${lover.name}.`); continue; }
    if (sp && Math.random() < (w.ge.soc ?? 0.5) * 0.6 + (rel(w, sp.id).f / 200)) discover(sp, cheater, lover, `от ${w.name}`, notify);
  }
}
function discover(sp, cheater, lover, how, notify) {
  bump(sp, cheater.id, { t: -45, r: 50, l: -20 });
  bump(sp, lover.id, { r: 60, t: -30 });
  sp.rAcc -= 3 * (sp.ge.att ?? 0.5);
  sp.remember(`Я узнал(а) ${how}: ${cheater.name} был(а) с ${lover.name}.`);
  sp.th = `${cheater.name}... как ты могла?!`;
  M.discovered = (M.discovered || 0) + 1;
  notify?.(`${sp.name} узнал(а) ${how} об измене: ${cheater.name} и ${lover.name}.`);
}

// ---------------------------------------------------------------------
//  Разговор Вождя с человеком: как он отзовётся, зависит от характера,
//  настроения и того, что между вами уже было.
// ---------------------------------------------------------------------
export const TALK = [
  { id: "day", ru: "Как прошёл твой день?", d: { f: 3, t: 1 } },
  { id: "story", ru: "Рассказать забавную историю", d: { f: 4 }, like: "soc" },
  { id: "dreams", ru: "Поговорить о мечтах", d: { f: 3, l: 1, t: 2 }, like: "cur" },
  { id: "support", ru: "Поддержать её начинания", d: { t: 4, f: 2 }, like: "att" },
  { id: "near", ru: "Мне хорошо рядом с тобой", d: { l: 4, f: 2 }, romantic: true },
  { id: "compliment", ru: "Сделать комплимент", d: { l: 3, f: 1 }, romantic: true },
  { id: "evening", ru: "Предложить вечер вдвоём", d: { l: 5, t: 1 }, romantic: true, need: 25 },
  { id: "apologize", ru: "Извиниться и выслушать", d: { r: -15, t: 3 } },
  { id: "complain", ru: "Высказать недовольство", d: { r: 6, t: -2 }, honest: true },
  { id: "quarrel", ru: "Начать ссору", d: { r: 18, f: -6, l: -4, t: -5 }, harsh: true },
];
const REPLY = {
  warm: ["Ты умеешь сделать день светлее.", "Спасибо... мне приятно.", "Побудь со мной ещё немного.", "С тобой спокойно.", "Я рада, что ты рядом."],
  shy: ["Ой... я даже не знаю, что сказать.", "Не смотри так, я смущаюсь.", "Это... очень мило."],
  cool: ["Хм. Ладно.", "Может быть.", "Не сейчас, я занята.", "Посмотрим."],
  hurt: ["Зачем ты так?", "Оставь меня.", "Я это запомню.", "Мне больно это слышать."],
  angry: ["Уходи!", "Не подходи ко мне.", "Ты всё испортил."],
  forgive: ["...Хорошо. Я выслушаю.", "Ладно. Но больше так не делай.", "Я уже не так сержусь."],
};
export function talk(s, opt, godId = GOD_ID) {
  const r = rel(s, godId), g = s.ge;
  let k = 1;
  if (opt.like) k *= 0.6 + (g[opt.like] ?? 0.5);
  if (opt.romantic) k *= (s.isChild() ? 0 : 0.4 + (g.lib ?? 0.5)) * (r.r > 40 ? 0.2 : 1) * (r.f + r.l < (opt.need ?? 0) ? 0.3 : 1);
  if (s.mood < -0.1 || s.hunger > 0.75 || s.fatigue > 0.8) k *= 0.5; // не в духе
  if (r.r > 50 && !opt.harsh && opt.id !== "apologize") k *= 0.3;
  const d = {};
  for (const [key, v] of Object.entries(opt.d)) d[key] = v > 0 ? v * k : v * (opt.harsh ? 1.2 - (g.emp ?? 0.5) * 0.4 : 1);
  if (opt.id === "apologize") d.r = -15 * (0.4 + (g.emp ?? 0.5));
  // одно и то же по кругу надоедает
  s.lastTalk = s.lastTalk || {};
  const tick = Math.floor(M.year * 240);
  if (s.lastTalk[opt.id] && tick - s.lastTalk[opt.id] < 30) for (const key of Object.keys(d)) if (d[key] > 0) d[key] *= 0.2;
  s.lastTalk[opt.id] = tick;
  bump(s, godId, d);
  if (opt.harsh || opt.id === "complain") s.annoyed = 120;
  const after = rel(s, godId);
  let pool;
  if (opt.harsh) pool = after.r > 50 ? REPLY.angry : REPLY.hurt;
  else if (opt.id === "apologize") pool = after.r < 30 ? REPLY.forgive : REPLY.cool;
  else if (k < 0.5) pool = REPLY.cool;
  else if (opt.romantic && (g.fear ?? 0) > 0.55) pool = REPLY.shy;
  else pool = REPLY.warm;
  return pick(pool);
}

// Подарки: цветы, драгоценности, еда. У каждого свой любимый цветок (от рождения).
export const FLOWERS = ["dandelion", "poppy", "cornflower", "red_tulip", "orange_tulip", "pink_tulip", "white_tulip", "oxeye_daisy", "azure_bluet", "allium", "blue_orchid", "lily_of_the_valley", "sunflower", "rose_bush", "peony", "lilac"];
export const FLOWER_RU = { dandelion: "одуванчик", poppy: "мак", cornflower: "василёк", red_tulip: "красный тюльпан", orange_tulip: "оранжевый тюльпан", pink_tulip: "розовый тюльпан", white_tulip: "белый тюльпан", oxeye_daisy: "ромашку", azure_bluet: "хаустонию", allium: "лук-аллиум", blue_orchid: "синюю орхидею", lily_of_the_valley: "ландыш", sunflower: "подсолнух", rose_bush: "розы", peony: "пион", lilac: "сирень" };
export function favFlower(s) { if (s.favF == null) s.favF = Math.floor(((s.id * 2654435761) >>> 0) % FLOWERS.length); return FLOWERS[s.favF]; }
export function gift(s, typeId, godId = GOD_ID) {
  const n = typeId.replace("minecraft:", "");
  if (FLOWERS.includes(n)) {
    const fav = favFlower(s) === n;
    bump(s, godId, { l: fav ? 8 : 3, f: 3, r: -4 });
    return fav ? `Это же мой любимый — ${FLOWER_RU[n]}! Как ты узнал?` : "Цветок... спасибо.";
  }
  if (/diamond|emerald|gold_ingot|amethyst/.test(n)) { bump(s, godId, { l: 4, f: 3, t: 2, r: -6 }); return "Как красиво блестит! Это мне?"; }
  return null;
}
