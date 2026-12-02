// Меню Кристалла Наблюдателя
import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { Z, W, D, T, CMD_DEFS, KINDS, inside, get, set, surfaceY, standable } from "./grid.js";
import { hooks, M, ITEM_RU, DRIVE_RU, describe, habits, role, archive, conceiveWithGod, chronicle, GOD_ID, cyclePhase, fertility } from "./soul.js";
import { dictionary, sounds, translate } from "./lang.js";
import * as Store from "./store.js";
import { status as relStatus, relLines, boostWife, coldLevel } from "./relations.js";
import { RT, startInit, startJump, stopJump, toGrid, founderAt, extractTo, dimension, removeSoul, resetWorld } from "./live.js";

const fl = Math.floor;
const bar = (v, n = 10) => { const k = Math.max(0, Math.min(n, Math.round(v * n))); return "§a" + "■".repeat(k) + "§8" + "■".repeat(n - k) + "§r"; };
async function show(p, f) { try { const r = await f.show(p); return r.canceled ? null : r; } catch { return null; } }
const DEATH_RU = { famine: "голод", shade: "тени", murder: "убийство", age: "старость", drown: "утонули", fall: "падение", observer: "Бог", wolf: "волки", monster: "чудовища", unknown: "другое" };
const SEX = (s) => ((s.ge?.sex ?? s.x) === 1 ? "♀" : "♂");

export async function mainMenu(p) {
  if (RT.jump) {
    const r = await show(p, new ActionFormData().title("§1Прыжок во времени").body(`Идёт прыжок... год ${fl(M.year)}, людей: ${M.souls.size}`).button("Остановить прыжок").button("Закрыть"));
    if (r?.selection === 0) stopJump();
    return;
  }
  if (!Z.ready) {
    const r = await show(p, new ActionFormData().title("§1Кристалл Наблюдателя")
      .body(RT.init ? "Мир пробуждается..." : "Людей ещё нет.\n\nИстория начнётся там, где стоишь ты — хоть в доме, хоть в пещере. Вокруг тебя появятся первые люди: твоя жена. Ты — её Вождь и муж, бессмертный Бог. Остальных людей мир увидит позже — когда у вас родятся дети или придут чужие.")
      .button("§6Начать историю здесь").button("Закрыть"));
    if (r?.selection === 0) startInit(p.location, { founders: true, player: p });
    return;
  }
  const spouse = M.god?.spouse != null ? M.souls.get(M.god.spouse) : null;
  const f = new ActionFormData().title("§1Кристалл Наблюдателя")
    .body((M.flags.awaitSpouse ? "§6Время стоит. Посмотри на девушку и используй Кристалл, чтобы взять её в жёны.§r\n\n" : "") +
      (spouse ? `Жена Вождя: §6${spouse.name}§r. Наследников: ${[...M.souls.values()].filter((x) => x.par.includes(GOD_ID)).length}\n` : "") +
      `Год: §e${fl(M.year)}§r   Людей: §b${M.souls.size}§r   Поколений: §d${M.maxGen}§r\nМир: ${W}×${D}   Время: ${Store.UI.speed === 0 ? "§cпауза" : "×" + Store.UI.speed}`)
    .button("Скорость времени").button("§6Силы Бога").button("Люди")
    .button("Роды и родословная").button("Мир и открытия").button("Язык душ").button("Библиотека").button("Летопись")
    .button("Банк душ и коды").button("Настройки");
  const r = await show(p, f);
  if (!r) return;
  [timeMenu, godMenu, peopleMenu, familiesMenu, worldMenu, langMenu, libraryMenu, chronMenu, bankMenu, settingsMenu][r.selection]?.(p);
}

async function timeMenu(p) {
  const S = [0, 1, 5, 20, 100];
  const f = new ActionFormData().title("§1Скорость времени").body("Год жизни человека = одни сутки Minecraft (20 минут при ×1). Беременность — 9 месяцев (15 минут).");
  for (const s of S) f.button(s === 0 ? "§cПауза" : (s === Store.UI.speed ? "§2> " : "") + "×" + s);
  f.button(`Небо ускоряется: ${Store.UI.sky ? "§aда" : "§cнет"}`);
  const r = await show(p, f);
  if (!r) return;
  if (r.selection < S.length) Store.UI.speed = S[r.selection];
  else { Store.UI.sky = !Store.UI.sky; return timeMenu(p); }
}

async function jumpMenu(p) {
  const f = new ActionFormData().title("§5Прыжок во времени")
    .body(`Мир проживёт годы за минуты по тем же законам. Год жизни людей — это сутки Minecraft.\n\n§7Чем больше людей, тем дольше. Сейчас людей: ${M.souls.size}. 10 лет могут занять несколько минут.`);
  const Y = [1, 5, 10, 20];
  for (const y of Y) f.button(`${y} ${y === 1 ? "год" : "лет"}`);
  const r = await show(p, f);
  if (r) startJump(Y[r.selection], p);
}

// ---------------------------------------------------------------------
//  Силы Бога
// ---------------------------------------------------------------------
async function godMenu(p) {
  const r = await show(p, new ActionFormData().title("§6Силы Бога")
    .body("Души видят тебя как странное существо. Как они отнесутся к твоим чудесам — решат сами.")
    .button("Свет (факел перед тобой)").button("Дождь").button("Ясное небо").button("Молния (в того, на кого смотришь)")
    .button("Пища (ягодный куст перед тобой)").button("Исцелить всех рядом").button("Сказать слово")
    .button(`Бессмертие: ${M.flags.immortal === false ? "§cвыкл" : "§aвкл"}`).button("Назад"));
  if (!r) return;
  const g = toGrid(p.location), v = p.getViewDirection();
  const fx = Math.round(g.x + v.x * 2), fz = Math.round(g.z + v.z * 2);
  const near = [...M.souls.values()].filter((s) => Math.abs(s.x - g.x) + Math.abs(s.z - g.z) <= 10);
  const witness = (t) => { for (const s of near) { s.th = t; s.rAcc += 0.3 * s.ge.cur - 0.3 * s.ge.fear; s.remember("Бог сотворил чудо."); } };
  switch (r.selection) {
    case 0: { const y = surfaceY(fx, fz); if (inside(fx, y, fz)) { set(fx, y, fz, T.TORCH); witness("Огонь возник из ничего!"); } break; }
    case 1: try { dimension().setWeather("Rain"); } catch { } witness("С неба льётся вода."); break;
    case 2: try { dimension().setWeather("Clear"); } catch { } break;
    case 3: {
      const hit = p.getEntitiesFromViewDirection({ maxDistance: 30 })[0]?.entity;
      if (!hit) { p.sendMessage("§7Посмотри на цель."); break; }
      try { dimension().spawnEntity("minecraft:lightning_bolt", hit.location); } catch { }
      const sid = hit.getDynamicProperty?.("fl3:id");
      const s = sid !== undefined ? M.souls.get(sid) : null;
      if (s) { s.hurt(8, null, "observer"); s.remember("Небо ударило меня огнём."); }
      witness("Небесный огонь!");
      break;
    }
    case 4: { const y = surfaceY(fx, fz); if (standable(fx, y, fz)) { set(fx, y, fz, T.BUSH); witness("Из земли вырос куст с ягодами."); } break; }
    case 5: for (const s of near) { s.hp = 20; s.pain = 0; } witness("Боль ушла... Это сделал Бог?"); break;
    case 6: return sayMenu(p);
    case 7: M.flags.immortal = M.flags.immortal === false; return godMenu(p);
    default: return mainMenu(p);
  }
}

async function sayMenu(p) {
  const f = new ActionFormData().title("§6Сказать слово").body("Люди рядом (до 8 блоков) услышат звук. Что он для них будет значить — решат сами.");
  for (const s of M.syl) f.button(`«${s}»`);
  const r = await show(p, f);
  if (!r) return;
  const g = toGrid(p.location);
  let n = 0;
  for (const s of M.souls.values()) if (Math.abs(s.x - g.x) + Math.abs(s.z - g.z) <= 8) { s.heard = r.selection; s.heardAge = 0; s.heardFrom = -1; s.rAcc += 0.2 * s.ge.cur; s.th = `Бог сказал: «${M.syl[r.selection]}»?!`; n++; }
  p.sendMessage(n ? `§6Твой голос услышали: ${n}.` : "§7Рядом никого нет.");
}

// ---------------------------------------------------------------------
//  Люди
// ---------------------------------------------------------------------
async function peopleMenu(p, page = 0) {
  const g = toGrid(p.location);
  const list = [...M.souls.values()].sort((a, b) => (Math.abs(a.x - g.x) + Math.abs(a.z - g.z)) - (Math.abs(b.x - g.x) + Math.abs(b.z - g.z)));
  const shown = list.slice(page * 25, page * 25 + 25);
  const f = new ActionFormData().title(`§1Люди (${list.length})`).body("Ближайшие к тебе — первыми.");
  for (const s of shown) f.button(`§l${s.royal ? "§6" : ""}${s.name}§r ${SEX(s)} ${fl(s.age)} лет §8пок.${s.gen}\n§1${M.god?.spouse === s.id ? "Жена Вождя" : role(s)}`);
  const more = list.length > (page + 1) * 25;
  if (more) f.button("Дальше →");
  const r = await show(p, f);
  if (!r) return;
  if (r.selection < shown.length) return soulMenu(p, shown[r.selection]);
  if (more) return peopleMenu(p, page + 1);
}

export async function soulMenu(p, s) {
  if (!M.souls.has(s.id)) return;
  const g = s.ge;
  const drives = Object.entries(DRIVE_RU).map(([k, n]) => `${n}: ${bar(g[k] ?? 0)}`).join("\n");
  const inv = Object.entries(s.inv).map(([k, n]) => `${ITEM_RU[k] || k} ×${n}`).join(", ") || "пусто";
  const knows = Object.keys(s.known).filter((k) => k.startsWith("r:")).length;
  const cmds = Object.keys(s.known).filter((k) => k.startsWith("cmd:")).map((k) => CMD_DEFS.find((d) => "cmd:" + d.id === k)?.name).filter(Boolean);
  const st = s.stats;
  const body =
    `§l${s.name}§r ${SEX(s)} — ${fl(s.age)} лет, поколение ${s.gen}\n` +
    (s.parNames.length ? `Родители: ${s.parNames.join(" и ")}\n` : "§7Порождён миром§r\n") +
    `Кто он: §e${role(s)}§r (${describe(s)})\n` +
    `Здоровье: ${bar(s.hp / 20)}  Сытость: ${bar(1 - s.hunger)}\nБодрость: ${bar(1 - s.fatigue)}  Мана: ${bar((s.mana || 0) / s.maxMana())}\nНастроение: ${s.mood >= 0 ? "§a" : "§c"}${s.mood.toFixed(2)}§r\n\n` +
    `§dМысль: «${s.th}»§r\n\n` +
    `§lОтношение к Вождю:§r ${relStatus(s, GOD_ID)}\n${relLines(s, GOD_ID)}\n\n` +
    `§lПривычки (чему научился):§r ${habits(s)}\n` +
    `§lСделал:§r детей ${st.kids}, подарков ${st.gifts}, убийств ${st.kills}, зверей ${st.beasts}, теней ${st.shades}, построил ${st.placed}, изобретений ${knows}, книг ${s.books.length}` +
    (cmds.length ? `\n§dЗнает искусства: ${cmds.join(", ")}§r` : "") +
    `\n§lВ руках:§r ${inv}\n\n§lВрождённое:§r\n${drives}\nСкорость обучения: ${bar(g.lr / 0.06)}  Непредсказуемость: ${bar(g.temp / 2.5)}\n\n` +
    `§lВоспоминания:§r\n${s.mem.slice().reverse().join("\n") || "§7пусто"}`;
  const isSpouse = M.god && M.god.spouse === s.id;
  const canWed = M.god && !isSpouse && !s.isChild() && !M.souls.has(M.god.spouse);
  const f = new ActionFormData().title(`§1Разум: ${isSpouse ? "§6" : ""}${s.name}`).body((isSpouse ? "§6Жена Вождя§r\n" : s.royal ? "§6Правящий род§r\n" : "") + body);
  const acts = [];
  if (canWed) { f.button(`§6Взять в ${s.sex() === 1 ? "жёны" : "мужья"}`); acts.push("wed"); }
  if (isSpouse && s.sex() === 1) { f.button("§6Зачать наследника"); acts.push("heir"); }
  for (const [label, id] of [["Обновить", "upd"], ["Родословная", "tree"], ["§dИзвлечь в Кристалл Памяти", "shard"], ["§dУбрать в Банк душ", "bank"], ["Код разума", "code"], ["Назад", "back"]]) { f.button(label); acts.push(id); }
  const r = await show(p, f);
  if (!r) return;
  switch (acts[r.selection]) {
    case "wed": {
      const prev = M.god.spouse != null ? M.souls.get(M.god.spouse) : null;
      if (prev && prev !== s) { prev.wife = false; if (prev.spouse === GOD_ID) prev.spouse = null; }
      M.god.spouse = s.id; s.royal = true; s.wife = true; s.spouse = GOD_ID; boostWife(s);
      s.remember(`Бог выбрал меня. Я — ${s.sex() === 1 ? "жена" : "муж"} Вождя.`);
      s.th = "Бог выбрал меня...";
      archive(s);
      chronicle(`§6Вождь взял в ${s.sex() === 1 ? "жёны" : "мужья"} ${s.name}. Так начался правящий род.`, true);
      if (M.flags.awaitSpouse) { M.flags.awaitSpouse = false; Store.UI.speed = 1; p.sendMessage("§6История началась. Время пошло."); }
      return;
    }
    case "heir": {
      const g = toGrid(p.location);
      if (Math.abs(g.x - s.x) + Math.abs(g.z - s.z) > 3) { p.sendMessage("§7Подойди к ней ближе."); return; }
      if (s.preg) { p.sendMessage(`§7${s.name} уже ждёт ребёнка.`); return; }
      if (coldLevel(s) >= 1) { p.sendMessage(`§7${s.name} обижена и не хочет сейчас. Помирись с ней.`); return; }
      if (conceiveWithGod(s)) { chronicle(`${s.name}, жена Вождя, ждёт наследника.`, true); p.sendMessage(`§6${s.name} ждёт ребёнка.`); }
      else {
        const left = Math.max(5, Math.round(((0.4 - cyclePhase(s) + 1) % 1) * 100 / Math.max(1, Store.UI.speed || 1)));
        p.sendMessage(s.age > 44 + (s.ge.fert ?? 1) * 6 ? `§7${s.name} уже не может иметь детей.` : fertility(s) > 0 ? "§7В этот раз не получилось. Попробуй ещё раз." : `§7Сейчас не её дни. Попробуй примерно через ${left} сек.`);
      }
      return;
    }
    case "upd": return soulMenu(p, s);
    case "tree": return treeMenu(p, s.id, () => soulMenu(p, s));
    case "shard": if (!extractTo(p, s)) p.sendMessage("§cНужен пустой Кристалл Памяти в инвентаре."); return;
    case "bank": return toBank(p, s);
    case "code": return exportMenu(p, s);
    default: return peopleMenu(p);
  }
}

// ---------------------------------------------------------------------
//  Родословная и роды
// ---------------------------------------------------------------------
const person = (id) => M.people[id];
const label = (id) => {
  const r = person(id); if (!r) return "§8неизвестный";
  const alive = M.souls.has(+id);
  return `${alive ? "§a" : "§7"}${r.n}§r ${r.x === 1 ? "♀" : "♂"} §8(${r.b}–${alive ? "" : r.d ?? "?"})`;
};
function ancestors(id, depth, pre = "") {
  const r = person(id);
  if (!r || depth === 0) return [];
  const out = [];
  r.p.forEach((pid, i) => {
    out.push(`${pre}${i === r.p.length - 1 ? "└" : "├"} ${label(pid)}`);
    out.push(...ancestors(pid, depth - 1, pre + "   "));
  });
  return out;
}
function children(id) { return Object.entries(M.people).filter(([, r]) => r.p.includes(+id) || r.p.includes(id)).map(([cid]) => cid); }
function descendants(id, depth, pre = "") {
  if (depth === 0) return [];
  const out = [];
  const ch = children(id);
  ch.forEach((cid, i) => { out.push(`${pre}${i === ch.length - 1 ? "└" : "├"} ${label(cid)}`); out.push(...descendants(cid, depth - 1, pre + "   ")); });
  return out;
}
async function treeMenu(p, id, back) {
  const anc = ancestors(id, 4), desc = descendants(id, 4);
  const body = `§l${label(id)}§r\n\n§lПредки:§r\n${anc.join("\n") || "§7порождён миром"}\n\n§lПотомки:§r\n${desc.join("\n") || "§7нет"}\n\n§a■§r жив   §7■§r умер`;
  const r = await show(p, new ActionFormData().title("§1Родословная").body(body).button("Назад"));
  if (r && back) back();
}
function founderOf(id, seen = 0) {
  const r = person(id);
  if (!r || !r.p.length || seen > 60) return id;
  return founderOf(r.p.find((x) => person(x)?.x === 1) ?? r.p[0], seen + 1); // род по матери
}
async function familiesMenu(p) {
  const fam = {};
  for (const s of M.souls.values()) { const f = founderOf(s.id); (fam[f] = fam[f] || []).push(s); }
  const list = Object.entries(fam).sort((a, b) => b[1].length - a[1].length).slice(0, 20);
  const royals = [...M.souls.values()].filter((x) => x.royal);
  const f = new ActionFormData().title("§1Роды").body("Род считается по материнской линии — от самой первой прародительницы.\nНажми на род, чтобы увидеть родословную прародителя.");
  for (const [fid, ms] of list) f.button(`Род ${person(fid)?.n || "?"} — §2${ms.length} живых\n§8поколения до ${Math.max(...ms.map((s) => s.gen))}`);
  if (royals.length) f.button(`§6Правящий род Вождя — ${royals.length} живых`);
  f.button("Назад");
  const r = await show(p, f);
  if (!r) return;
  if (r.selection < list.length) return treeMenu(p, list[r.selection][0], () => familiesMenu(p));
  if (royals.length && r.selection === list.length) return treeMenu(p, GOD_ID, () => familiesMenu(p));
  mainMenu(p);
}

// ---------------------------------------------------------------------
//  Мир, язык, библиотека, летопись
// ---------------------------------------------------------------------
async function worldMenu(p) {
  const firsts = Object.values(M.firsts).sort((a, b) => a.y - b.y).map((v) => `§8${v.y}§r ${v.t}`);
  const cmds = M.cmds.map((c) => { const d = CMD_DEFS.find((x) => x.id === c.id); return c.found ? `§d${d.name}§r «${c.seq.map((i) => M.syl[i]).join("-")}» — ${d.d} §8(${c.by}, ${c.y} г.)` : "§8??? — ещё не открыто"; });
  const deaths = Object.entries(M.deaths).map(([k, v]) => `${DEATH_RU[k] || k}: ${v}`).join(", ");
  const trades = Object.entries(M.trade).sort((a, b) => b[1] - a[1]).slice(0, 5);
  // «деньги»: вещь, которую чаще всего отдают в обмен на разное
  const give = {};
  for (const [k, n] of Object.entries(M.trade)) { const it = k.split("→")[1]; give[it] = give[it] || { n: 0, kinds: new Set() }; give[it].n += n; give[it].kinds.add(k.split("→")[0]); }
  const money = Object.entries(give).filter(([it, v]) => v.n >= 15 && v.kinds.size >= 3 && !/berries|meat|bread|apple|wheat/.test(it)).sort((a, b) => b[1].n - a[1].n)[0];
  const beasts = KINDS.map((k, i) => `${k.name} ${Z.beasts.filter((b) => (b.kind || 0) === i).length}`).join(", ");
  const body =
    `Год §e${fl(M.year)}§r. Людей: ${M.souls.size}. Родилось: ${M.births}. Поколений: ${M.maxGen}. Мир: ${W}×${D}.\n` +
    `Умерло: ${deaths || "никто"}\nЗвери: ${beasts}. Теней: ${Z.shades.length}. Ягодных кустов: ${Z.bushes.size}, полей: ${Z.crops.size}, книг: ${Z.texts.size}\n\n` +
    `§lОбмен:§r ${trades.length ? trades.map(([k, n]) => `${k.split("→").map((x) => ITEM_RU[x]).join(" → ")} (${n})`).join("; ") : "§7пока не меняются"}\n` +
    (money ? `§6Похоже, у них появились деньги: ${ITEM_RU[money[0]]}§r\n` : "") +
    `\n§lОткрытия людей:§r\n${firsts.join("\n") || "§7пока ничего"}\n\n§lИскусства (тайные законы мира):§r\n${cmds.join("\n")}`;
  const r = await show(p, new ActionFormData().title("§1Мир и открытия").body(body).button("Назад"));
  if (r) mainMenu(p);
}

async function langMenu(p) {
  const rows = dictionary().map(({ syl, n, m }) =>
    `§l«${syl}»§r ${n ? `— ${n} раз. ` : "— §7не звучало"}${m ? `§aзначит «${m.word}» §8(в ${m.lift.toFixed(1)} раза чаще обычного)` : n ? "§7значение неясно" : ""}`);
  const known = dictionary().filter((x) => x.m).length;
  const r = await show(p, new ActionFormData().title("§1Язык душ")
    .body(`Значений никто не задавал. Переводчик смотрит, в каких ситуациях звучит каждый звук. Понятных слов: §a${known}§r из ${M.syl.length}.\n\n` + rows.join("\n")).button("Назад"));
  if (r) mainMenu(p);
}

async function libraryMenu(p) {
  const books = [...Z.texts.values()];
  const body = books.length
    ? books.map((b) => `§8${b.y} г., ${b.by}:§r «${sounds(b.sym)}»\n   §7перевод: ${translate(b.sym) || "непонятно"}`).join("\n")
    : "Книг пока нет. Чтобы появились книги, люди должны изобрести их, записать в них свои слова и положить на подставку.";
  const r = await show(p, new ActionFormData().title("§1Библиотека").body(body).button("Назад"));
  if (r) mainMenu(p);
}

async function chronMenu(p) {
  const body = M.chronicle.slice().reverse().slice(0, 80).map((c) => `§8${c.y}§r ${c.t}`).join("\n") || "Пусто.";
  const r = await show(p, new ActionFormData().title("§1Летопись").body(body).button("Назад"));
  if (r) mainMenu(p);
}

// ---------------------------------------------------------------------
//  Отчёт после прыжка — с графиками
// ---------------------------------------------------------------------
function chart(rows, key, label) {
  if (!rows.length) return "";
  const max = Math.max(1, ...rows.map((r) => r[key]));
  return `§l${label}:§r\n` + rows.map((r) => `§8${String(r.y).padStart(4, " ")}§r ${"§b" + "■".repeat(Math.round(r[key] / max * 16))}§r ${r[key]}`).join("\n");
}
export async function jumpReport(j) {
  const p = j.player;
  if (!p?.isValid) return;
  const fromY = fl(j.from / 2400), hist = M.hist.filter((h) => h.y >= fromY);
  const stepY = Math.max(1, Math.ceil(hist.length / 12));
  const rows = hist.filter((_, i) => i % stepY === 0 || i === hist.length - 1);
  const births = rows.map((r, i) => ({ y: r.y, v: i ? r.b - rows[i - 1].b : 0 }));
  const newFirsts = Object.entries(M.firsts).filter(([k]) => !j.firsts0.has(k)).map(([, v]) => `§8${v.y}§r ${v.t}`);
  const dd = Object.entries(M.deaths).map(([k, v]) => [k, v - (j.deaths0[k] || 0)]).filter(([, v]) => v > 0).map(([k, v]) => `${DEATH_RU[k] || k}: ${v}`).join(", ");
  const souls = [...M.souls.values()];
  const kinds = {};
  for (const s of souls) for (const t of describe(s).split(", ")) kinds[t] = (kinds[t] || 0) + 1;
  const killer = souls.reduce((a, s) => (!a || s.stats.kills > a.stats.kills ? s : a), null);
  const body =
    `§lПрошло ${j.years} ${j.years === 1 ? "год" : "лет"}§r (за ${fl((j.t1 - j.t0) / 1000)} сек)\n` +
    `Людей: ${j.pop0} → §b${M.souls.size}§r   Поколений: ${j.gen0} → §d${M.maxGen}\nРодилось: ${M.births - j.births0}   Умерло: ${dd || "никто"}\n\n` +
    chart(rows, "p", "Население") + "\n\n" + chart(births.map((b) => ({ y: b.y, b: b.v })), "b", "Рождения") + "\n\n" +
    `§lНовое в мире:§r\n${newFirsts.length ? newFirsts.join("\n") : "§7ничего нового"}\n\n` +
    (killer && killer.stats.kills ? `§cСамый опасный: ${killer.name} (убийств: ${killer.stats.kills})§r\n` : "") +
    `§lКакие люди живут:§r ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(", ")}`;
  await show(p, new ActionFormData().title("§5Итоги прыжка").body(body).button("Понятно"));
}

// ---------------------------------------------------------------------
//  Банк душ и коды
// ---------------------------------------------------------------------
async function toBank(p, s) {
  Store.bankPut(s);
  removeSoul(s, `${s.name} исчез из мира — его разум убран в Банк душ.`);
  p.sendMessage(`§dРазум ${s.name} в Банке душ.`);
}
async function bankMenu(p) {
  const list = Store.bankList();
  const f = new ActionFormData().title("§1Банк душ")
    .body(`Разумы, убранные из мира. Они заморожены: время для них не идёт. Всё хранится в самом мире и переживает обновления.\n\nВ банке: ${list.length}`);
  list.forEach((b) => f.button(`${b.name} §8${b.age} лет, пок.${b.gen}\n§1убран в ${b.y} г.`));
  f.button("Вселить разум по коду").button("Назад");
  const r = await show(p, f);
  if (!r) return;
  if (r.selection < list.length) {
    const b = list[r.selection];
    const c = await show(p, new ActionFormData().title(b.name).body("Вернуть этот разум в мир рядом с тобой?").button("§aВернуть").button("Код разума").button("Назад"));
    if (!c) return;
    if (c.selection === 0) {
      const s = Store.soulFromData(b.data, { newId: true });
      if (placeNear(p, s, "Тьма... и снова свет. Сколько прошло времени?")) { list.splice(r.selection, 1); Store.bankSave(list); }
    } else if (c.selection === 1) await show(p, new ModalFormData().title(`Код: ${b.name}`).textField("Скопируй весь текст из поля:", "", { defaultValue: "FL4:" + JSON.stringify(b.data) }));
    return;
  }
  if (r.selection === list.length) {
    const m = await show(p, new ModalFormData().title("Вселить разум").textField("Вставь код разума (FL4:... или FL3:...)", "FL4:..."));
    if (!m) return;
    try { const s = Store.importCode(String(m.formValues[0] || "")); placeNear(p, s, "Я очнулся в незнакомом мире. Что случилось?"); }
    catch (e) { p.sendMessage("§cНе получилось: " + e.message); }
    return;
  }
  mainMenu(p);
}
function placeNear(p, s, memory) {
  const placed = founderAt(p.location, s.name, true);
  if (!placed) return false;
  M.souls.delete(placed.id); delete M.people[placed.id];
  s.x = placed.x; s.y = placed.y; s.z = placed.z;
  s.remember(memory); s.th = "Где я?..";
  M.souls.set(s.id, s);
  archive(s);
  p.sendMessage(`§aРазум ${s.name} в мире.`);
  return true;
}
async function exportMenu(p, s) {
  const code = Store.exportCode(s);
  await show(p, new ModalFormData().title(`Код разума: ${s.name}`)
    .textField(`Скопируй весь текст (${code.length} символов). В другом мире: Кристалл → Банк душ и коды → Вселить разум по коду.`, "", { defaultValue: code }));
}

async function settingsMenu(p) {
  const r = await show(p, new ActionFormData().title("§1Настройки")
    .button(`Мысли над головой: ${Store.UI.showThoughts ? "§aвкл" : "§cвыкл (только имя)"}`)
    .button(`Речь душ в чате: ${Store.UI.chatSpeech ? "§aвкл" : "§cвыкл"}`)
    .button(`Генезис (первые 10 лет): ${M.flags.noGenesis ? "§cвыкл" : "§aвкл"}`)
    .button("Посадить человека здесь")
    .button("§dБиология и отношения")
    .button("Проверить разум жены (ИИ)")
    .button("§cНачать историю заново")
    .button("Назад"));
  if (!r) return;
  if (r.selection === 0) { Store.UI.showThoughts = !Store.UI.showThoughts; return settingsMenu(p); }
  if (r.selection === 1) { Store.UI.chatSpeech = !Store.UI.chatSpeech; return settingsMenu(p); }
  if (r.selection === 2) { M.flags.noGenesis = !M.flags.noGenesis; return settingsMenu(p); }
  if (r.selection === 3) { founderAt(p.location); return; }
  if (r.selection === 4) return bioMenu(p);
  if (r.selection === 5) { return hooks.checkAI?.(p); }
  if (r.selection === 6) {
    const c = await show(p, new ActionFormData().title("§cНачать заново?").body("Все люди, жена, дети, летопись и память жены будут стёрты. Банк душ останется. Постройки в мире останутся. Отменить нельзя.").button("§cДа, стереть всё").button("Отмена"));
    if (c?.selection === 0) resetWorld();
    return;
  }
  if (r.selection === 99) {
    const c = await show(p, new ActionFormData().title("Переселение").body("Мир душ будет создан заново вокруг тебя. Люди сохранят разум и память, но окажутся в незнакомом месте. Старые постройки останутся на прежнем месте.").button("§6Переселить").button("Отмена"));
    if (c?.selection === 0) startInit(p.location, { keepSouls: true, size: W });
    return;
  }
  mainMenu(p);
}

void world; void get;

async function bioMenu(p) {
  const F = M.flags;
  const r = await show(p, new ActionFormData().title("§dБиология и отношения")
    .body("Настройки мира. Всё остальное — гены и жизнь самих людей.")
    .button(`Срок беременности: ${F.pregMonths ?? 9} мес.`)
    .button(`Шанс зачатия: ×${F.conceiveMul ?? 1}`)
    .button("Назад"));
  if (!r) return;
  const cyc = (v, list) => list[(list.indexOf(v) + 1) % list.length];
  if (r.selection === 0) F.pregMonths = cyc(F.pregMonths ?? 9, [6, 9, 12]);
  else if (r.selection === 1) F.conceiveMul = cyc(F.conceiveMul ?? 1, [0, 0.5, 1, 2]);
  else return settingsMenu(p);
  return bioMenu(p);
}
