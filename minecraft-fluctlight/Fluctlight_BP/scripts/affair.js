// =====================================================================
//  Другие женщины Вождя и то, что из этого получается.
//  Всё происходит за кадром: показываются только слова и последствия.
//  Любовь женщины к Вождю растёт от разговоров, подарков, объятий;
//  при любви >= 50 открываются «Позвать с собой» и «Остаться наедине».
//  Свидетели (люди в 12 блоках) могут рассказать жене — не сразу и не все.
//  Жена, узнав, обижается и ревнует; прощает медленно, а повторы — ещё медленнее.
// =====================================================================
import { M, GOD_ID, SK, fertility, conceiveWithGod, chronicle, hooks } from "./soul.js";
import { Z } from "./grid.js";
import { rel, bump } from "./relations.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const pick = (a) => a[Math.floor(Math.random() * a.length)];
// main.js подключает сюда свои действия: say(w, heard, line) — жена говорит с Вождём; snub(w, other) — колкость сопернице
export const AH = { confront: null, snub: null, notify: null };

export const wifeOf = () => (M.god?.spouse != null ? M.souls.get(M.god.spouse) || null : null);
export const godPos = () => Z.gods[0] || null;
const man = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
const nearGod = (o, r = 12) => { const g = godPos(); return !!g && Math.abs(o.x - g.x) + Math.abs(o.z - g.z) <= r && Math.abs(o.y - g.y) <= 4; };

// Кровное родство с Вождём: его дети, внуки (в том числе внебрачные) и дальше
export function isGodKin(s) {
  if (!s || s.wife) return false;
  if (s.bastard) return true;
  const seen = new Set(), q = [...(s.par || [])];
  let n = 0;
  while (q.length && n++ < 200) {
    const id = q.shift();
    if (id === GOD_ID) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const p = M.souls.get(id)?.par ?? M.people?.[id]?.p;
    if (p) q.push(...p);
  }
  return !!(s.royal && s.par?.length);
}
// Можно ли с ней сблизиться вообще: взрослая женщина, не жена, не родня
export function affairCandidate(s) {
  return !!s && s.sex() === 1 && !s.wife && s.age >= 16 && !s.isChild() && !isGodKin(s) && s.id !== M.god?.spouse;
}
export function affairOptions(s) {
  if (!affairCandidate(s)) return { call: false, alone: false };
  const r = rel(s, GOD_ID);
  const ok = r.l >= 50 && r.r < 45;
  return { call: ok, alone: ok };
}
// Согласие женщины: любовь, характер, обида; замужние — осторожнее (верность и любовь к мужу)
export function willingness(s) {
  const r = rel(s, GOD_ID), g = s.ge;
  let p = 0.3 + r.l / 180 + (g.lib ?? 0.5) * 0.3 - r.r / 120 + (r.t - 25) / 400;
  const hus = s.spouse != null && s.spouse !== GOD_ID ? M.souls.get(s.spouse) : null;
  if (hus) p -= 0.15 + (g.att ?? 0.5) * 0.35 + rel(s, hus.id).l / 250;
  return clamp(p, 0.03, 0.95);
}
const REFUSE_FREE = ["Не сегодня... Мне нужно время.", "Я ещё не готова, Вождь.", "Давай не будем торопиться."];
const REFUSE_MARRIED = ["У меня есть муж. Я не могу так с ним.", "Нет... Я его люблю. Прости.", "Что ты, Вождь! Что скажут люди... и муж?"];
const YES_CALL = ["Хорошо, я пойду с тобой.", "Куда ты — туда и я.", "Пойдём. Мне интересно, куда ты меня ведёшь."];
const BUSY = ["Мне нужно ещё прийти в себя. Не так часто.", "Подожди, давай позже."];

// «Позвать с собой»: она идёт следом
export function callAlong(s) {
  const p = Math.min(0.95, willingness(s) + 0.3);
  if (Math.random() > p) { bump(s, GOD_ID, { t: -1 }); const line = s.spouse != null && M.souls.has(s.spouse) ? pick(REFUSE_MARRIED) : pick(REFUSE_FREE); s.th = line; return { ok: false, say: line }; }
  s.task = { k: SK.FOLLOW, t: 0, done: false, ordered: true };
  s.order = { k: SK.FOLLOW, until: Z.step + 1500 };
  bump(s, GOD_ID, { f: 1, l: 1 });
  const line = pick(YES_CALL); s.th = line;
  return { ok: true, say: line };
}
// «Остаться наедине»: всё за кадром. Возвращает {ok, say, conceived}
export function goAlone(s) {
  if (s.preg) { const l = "Я жду ребёнка... Не сейчас, Вождь."; s.th = l; return { ok: false, say: l }; }
  if (Z.step - (s.aloneAt ?? -99999) < 240) { const l = pick(BUSY); s.th = l; return { ok: false, say: l }; }
  if (Math.random() > willingness(s)) {
    bump(s, GOD_ID, { t: -2, l: -1 });
    const l = s.spouse != null && s.spouse !== GOD_ID && M.souls.has(s.spouse) ? pick(REFUSE_MARRIED) : pick(REFUSE_FREE);
    s.th = l; return { ok: false, say: l };
  }
  s.aloneAt = Z.step;
  bump(s, GOD_ID, { l: 6, f: 3, t: 3 });
  s.rAcc += 3 * (s.ge.lib ?? 0.5);
  s.mood = Math.min(1, s.mood + 0.15);
  s.godLover = (s.godLover || 0) + 1;
  s.remember("Мы с Вождём остались наедине.");
  s.hold = 150; s.task = { k: SK.SLEEP, t: 0, done: false, stay: true };
  const log = (M.flags.gaff = M.flags.gaff || []);
  let rec = log.find((x) => x.id === s.id);
  if (!rec) log.push(rec = { id: s.id, name: s.name, n: 0 });
  rec.n++; rec.y = Math.floor(M.year);
  let conceived = false;
  if (fertility(s) > 0 && conceiveWithGod(s, false)) {
    conceived = true;
    chronicle(`${s.name} ждёт ребёнка от Вождя.`, false);
  }
  scene(s, "alone");
  const l = pick(["Мне было хорошо с тобой.", "Никому не говори... Пусть это останется между нами.", "Рядом с тобой я забываю обо всём."]);
  s.th = l;
  return { ok: true, say: l, conceived };
}

// ---------------------------------------------------------------------
//  Близость с женой Вождя («Остаться наедине»): всё за кадром, экран темнеет.
//  Зачатие бывает только здесь (дни цикла и травяной отвар учитываются в conceiveWithGod).
// ---------------------------------------------------------------------
const WIFE_NO = {
  off: ["Не сейчас, любимый. Я ещё не отошла от обиды.", "Мне обидно, и я не хочу... Дай мне время.", "Не после того, что было. Не сегодня."],
  betray: ["Не прикасайся ко мне. Ты был с другой.", "После этого? Нет. Мне больно."],
  tired: ["Я так устала... Давай просто полежим рядом, обнимемся.", "Сил совсем нет, родной. Давай позже?", "Прости, я еле стою на ногах."],
  hurt: ["Мне больно, любимый... Не сейчас.", "Я ранена, дай мне прийти в себя."],
  hungry: ["Я голодна, любимый, голова кружится. Сначала поедим?", "Давай сначала поедим, а потом уже побудем вместе."],
  preg: ["Малыш во мне... Давай просто обнимемся, родной.", "Не сейчас, любимый, мне тяжело. Просто побудь рядом."],
  cold: ["Мне ещё нужно к тебе привыкнуть, Вождь.", "Не торопи меня, пожалуйста."],
  often: ["Дай мне немного прийти в себя, любимый.", "Подожди чуть-чуть... не так часто."],
};
const WIFE_YES = ["Идём, любимый... Только ты и я.", "Да... Побудем вместе.", "Я так этого хотела, родной. Иди ко мне.", "Пойдём, милый. Закроем глаза на целый мир."];
const WIFE_AFTER = ["Как же мне хорошо с тобой, любимый...", "Не отпускай меня. Просто полежим вот так.", "Я люблю тебя, родной. Очень.", "Ты — мой дом, ты знаешь?", "Мм... Хорошо, что ты у меня есть."];
// Согласна ли она сейчас. {ok:true} или {ok:false, say, why}
export function wifeConsent(w) {
  const r = rel(w, GOD_ID), no = (why) => ({ ok: false, why, say: pick(WIFE_NO[why]) });
  if (w.knowsAffair && !w.knowsAffair.forgiven) return no("betray");
  if (r.r >= 22) return no("off");
  if (r.l < 35 || r.t < 10) return no("cold");
  if ((w.fatigue ?? 0) > 0.9) return no("tired");
  if ((w.hp ?? 20) < 8) return no("hurt");
  if ((w.hunger ?? 0) > 0.88) return no("hungry");
  if (w.preg) return no("preg");
  if (Z.step - (w.aloneAt ?? -99999) < 240) return no("often");
  return { ok: true, say: pick(WIFE_YES) };
}
// Сама близость (после неё — тёплая фраза). Возвращает {conceived, say}
export function wifeIntimacy(w) {
  w.aloneAt = Z.step;
  bump(w, GOD_ID, { l: 4, f: 2, t: 2, r: -2 });
  w.rAcc += 2 * (w.ge.lib ?? 0.5) + 1;
  w.mood = Math.min(1, (w.mood ?? 0) + 0.2);
  w.fatigue = Math.min(1, (w.fatigue ?? 0) + 0.12);
  w.remember?.("Мы с мужем остались наедине. Мне было тепло.");
  let conceived = false;
  if (!w.preg && fertility(w) > 0 && conceiveWithGod(w, true)) {
    conceived = true; w.wantChild = 0;
    chronicle(`${w.name}, жена Вождя, ждёт наследника.`, false);
  }
  const say = pick(WIFE_AFTER); w.th = say;
  return { conceived, say };
}

// ---------------------------------------------------------------------
//  Свидетели и сплетни
// ---------------------------------------------------------------------
const SEV = { alone: 1, kiss: 0.6, hug: 0.2, gift: 0.08 };
export function scene(lover, kind) {
  const g = godPos();
  if (!g || !lover) return;
  const sev = SEV[kind] ?? 0.1, w = wifeOf();
  const wit = [...M.souls.values()].filter((o) => o !== lover && !o.wife && o.age >= 6 && !o.isInfant() && nearGod(o));
  for (const o of wit) { bump(o, GOD_ID, { t: -3 * sev }); bump(o, lover.id, { t: -4 * sev }); }
  // жена видит сама
  if (w && w !== lover && nearGod(w)) seen(w, lover, kind, "своими глазами");
  else if (w && w !== lover && sev >= 0.2) tellLater(w, lover, kind, wit, sev);
  // муж женщины
  const hus = lover.spouse != null && lover.spouse !== GOD_ID ? M.souls.get(lover.spouse) : null;
  if (hus && hus !== w && sev >= 0.5) {
    if (nearGod(hus)) husbandLearns(hus, lover, "своими глазами");
    else tellLater(hus, lover, kind, wit.filter((o) => o !== hus), sev);
  }
}
function tellLater(target, lover, kind, wit, sev) {
  const gos = (M.flags.gossip = M.flags.gossip || []);
  for (const o of wit) {
    if (o.id === target.id) continue;
    const p = sev * (0.35 + (o.ge.soc ?? 0.5) * 0.55 + rel(o, target.id).f / 250);
    if (Math.random() < p) {
      gos.push({ to: target.id, from: o.id, fromName: o.name, lover: lover.id, kind, at: Z.step + 150 + Math.floor(Math.random() * 500) });
      break; // одного рассказчика достаточно
    }
  }
  if (gos.length > 30) gos.splice(0, gos.length - 30);
}
// раз в секунду: дошли ли сплетни
export function processGossip() {
  const gos = M.flags.gossip;
  if (!gos?.length) return;
  const due = gos.filter((x) => x.at <= Z.step);
  if (!due.length) return;
  M.flags.gossip = gos.filter((x) => x.at > Z.step);
  const w = wifeOf();
  for (const x of due) {
    const t = M.souls.get(x.to), lover = M.souls.get(x.lover);
    if (!t || !lover) continue;
    if (w && t.id === w.id) seen(t, lover, x.kind, `от ${x.fromName}`);
    else husbandLearns(t, lover, `от ${x.fromName}`);
  }
}
// жена увидела/услышала
function seen(w, lover, kind, how) {
  if (kind === "hug" || kind === "gift") {
    w.suspect = clamp((w.suspect || 0) + (kind === "hug" ? 30 : 10), 0, 100);
    w.jealousOf = lover.id;
    bump(w, GOD_ID, { r: kind === "hug" ? 7 : 2, t: -2 });
    bump(w, lover.id, { r: kind === "hug" ? 10 : 3, t: -3 });
    if (kind === "hug") w.remember(`Муж обнимал ${lover.name}. Мне это не нравится.`);
    w.th = kind === "hug" ? `Он обнимает ${lover.name}...` : `Подарок для ${lover.name}?`;
    return;
  }
  wifeFindsOut(w, lover, how, kind);
}
export function wifeFindsOut(w, lover, how, kind = "alone") {
  const sev = kind === "kiss" ? 0.6 : 1;
  const k0 = w.knowsAffair;
  // ту же новость в те же дни дважды не считаем
  if (k0 && !k0.forgiven && k0.id === lover.id && M.year - (k0.y ?? 0) < 0.05) { bump(w, GOD_ID, { r: 4 }); return; }
  const n = (w.affairN || 0) + 1;
  w.affairN = n;
  const first = n === 1;
  bump(w, GOD_ID, { r: (first ? 55 : 42) * sev, l: -(first ? 25 : 14) * sev, t: -(first ? 35 : 25) * sev, f: -10 * sev });
  bump(w, lover.id, { r: 60, t: -30, f: -20, l: -5 });
  w.knowsAffair = { id: lover.id, name: lover.name, y: M.year, how, forgiven: false, n };
  w.jealousOf = lover.id; w.suspect = 100;
  w.mood = Math.max(-1, w.mood - 0.4);
  w.rAcc -= 3 * (w.ge.att ?? 0.5);
  w.remember(`Я узнала: муж был с ${lover.name} (${how}).`);
  w.th = `${lover.name}... Как он мог?`;
  w.confront = { name: lover.name, how, kind, n, at: Z.step };
  M.flags.wifeKnew = (M.flags.wifeKnew || 0) + 1;
  chronicle(`${w.name} узнала, что Вождь был не только с ней.`, false);
  AH.notify?.(`§c${w.name} узнала об измене (${how}).`);
  if (hus(lover)) husbandLearns(hus(lover), lover, "от молвы");
}
const hus = (l) => (l.spouse != null && l.spouse !== GOD_ID ? M.souls.get(l.spouse) : null);
// муж женщины узнал
function husbandLearns(h, lover, how) {
  if (h.husbandKnew === lover.id && M.year - (h.husbandKnewY ?? -9) < 0.2) return;
  h.husbandKnew = lover.id; h.husbandKnewY = M.year;
  bump(h, GOD_ID, { r: 35, t: -30, f: -10 });
  bump(h, lover.id, { r: 35, t: -30, l: -25, f: -10 });
  h.rAcc -= 3 * (h.ge.att ?? 0.5);
  h.remember(`Я узнал(а): ${lover.name} была с Вождём (${how}).`);
  h.th = `${lover.name}, где ты была?!`;
  lover.rAcc -= 2; lover.th = "Он знает...";
  chronicle(`${h.name} узнал(а) о связи ${lover.name} с Вождём.`, false);
}
// Рождение внебрачного ребёнка: сходство лица может выдать
export function onBastard(child, mother) {
  const w = wifeOf();
  if (!w || mother.id === w.id) return;
  w.suspect = clamp((w.suspect || 0) + 50, 0, 100);
  w.jealousOf = mother.id;
  w.remember(`У ${mother.name} родился малыш. Он так похож на моего мужа...`);
  if (Math.random() < 0.65 || w.suspect >= 80) wifeFindsOut(w, mother, `по лицу малыша: ${child.name} слишком похож на Вождя`, "alone");
  const h = hus(mother);
  if (h && Math.random() < 0.3) husbandLearns(h, mother, "по лицу малыша");
}
hooks.onBastardBorn = onBastard;

// Жена и соперница: колкость при встрече (редко)
export function rivalCheck() {
  const w = wifeOf();
  const k = w?.knowsAffair;
  if (!w || !k || k.forgiven) return;
  const o = M.souls.get(k.id);
  if (!o || man(w, o) > 6) return;
  if (M.year - (k.snubY ?? -9) < 0.12) return;
  k.snubY = M.year;
  bump(w, o.id, { r: 6 });
  bump(o, w.id, { r: 8, f: -4 });
  o.th = "Жена Вождя смотрит на меня с ненавистью...";
  AH.snub?.(w, o);
}
