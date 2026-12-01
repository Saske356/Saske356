// Меню Кристалла Наблюдателя
import { world } from "@minecraft/server";
import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { Z, W, D, CMD_DEFS } from "./grid.js";
import { M, ITEM_RU, DRIVE_RU, describe, habits, role } from "./soul.js";
import * as Store from "./store.js";
import { RT, startInit, startJump, stopJump, toGrid, founderAt, extractTo } from "./live.js";

const fl = Math.floor;
const bar = (v) => { const n = Math.max(0, Math.min(10, Math.round(v * 10))); return "§a" + "■".repeat(n) + "§8" + "■".repeat(10 - n) + "§r"; };
async function show(p, f) { try { const r = await f.show(p); return r.canceled ? null : r; } catch { return null; } }
const DEATH_RU = { famine: "голод", shade: "тени", murder: "убийство", age: "старость", drown: "утонули", fall: "падение", observer: "Наблюдатель", unknown: "другое" };

export async function mainMenu(p) {
  if (RT.jump) {
    const r = await show(p, new ActionFormData().title("§1Прыжок во времени").body(`Идёт прыжок... год ${fl(M.year)}, людей: ${M.souls.size}`).button("Остановить прыжок").button("Закрыть"));
    if (r?.selection === 0) stopJump();
    return;
  }
  if (!Z.ready) {
    const r = await show(p, new ActionFormData().title("§1Кристалл Наблюдателя")
      .body(RT.init ? "Мир душ создаётся..." : "Мира душ ещё нет.\n\nСоздай его там, где стоишь: участок 64×64 блока станет миром, в котором будут жить души. Первых людей мир породит сам.")
      .button("Создать мир душ здесь").button("Закрыть"));
    if (r?.selection === 0) startInit(p.location);
    return;
  }
  const f = new ActionFormData().title("§1Кристалл Наблюдателя")
    .body(`Год: §e${fl(M.year)}§r   Людей: §b${M.souls.size}§r   Поколений: §d${M.maxGen}§r\nВремя: ${Store.UI.speed === 0 ? "§cпауза" : "×" + Store.UI.speed}`)
    .button("Скорость времени").button("§5Прыжок во времени").button("Люди").button("Мир и открытия")
    .button("Язык душ").button("Летопись").button("Сказать слово").button("Архив разумов").button("Настройки");
  const r = await show(p, f);
  if (!r) return;
  [timeMenu, jumpMenu, peopleMenu, worldMenu, langMenu, chronMenu, sayMenu, archiveMenu, settingsMenu][r.selection]?.(p);
}

async function timeMenu(p) {
  const S = [0, 1, 5, 20, 100];
  const f = new ActionFormData().title("§1Скорость времени").body("Год жизни души = одни сутки мира душ.");
  for (const s of S) f.button(s === 0 ? "§cПауза" : (s === Store.UI.speed ? "§2> " : "") + "×" + s);
  f.button(`Небо ускоряется: ${Store.UI.sky ? "§aда" : "§cнет"}`);
  const r = await show(p, f);
  if (!r) return;
  if (r.selection < S.length) Store.UI.speed = S[r.selection];
  else { Store.UI.sky = !Store.UI.sky; return timeMenu(p); }
}

async function jumpMenu(p) {
  const n = M.souls.size;
  const f = new ActionFormData().title("§5Прыжок во времени")
    .body(`Мир проживёт годы за минуты. Души будут жить, учиться, рождаться и умирать по тем же законам.\n\n§7Чем больше людей, тем дольше прыжок. Сейчас людей: ${n}. 100 лет могут занять несколько минут.`);
  const Y = [1, 10, 50, 100];
  for (const y of Y) f.button(`${y} ${y === 1 ? "год" : "лет"}`);
  const r = await show(p, f);
  if (!r) return;
  startJump(Y[r.selection], p);
}

export async function jumpReport(j) {
  const p = j.player;
  if (!p?.isValid) return;
  const newFirsts = Object.entries(M.firsts).filter(([k]) => !j.firsts0.has(k)).map(([, v]) => `§8${v.y}§r ${v.t}`);
  const dd = Object.entries(M.deaths).map(([k, v]) => [k, v - (j.deaths0[k] || 0)]).filter(([, v]) => v > 0).map(([k, v]) => `${DEATH_RU[k] || k}: ${v}`).join(", ");
  const souls = [...M.souls.values()];
  const kinds = {};
  for (const s of souls) for (const t of describe(s).split(", ")) kinds[t] = (kinds[t] || 0) + 1;
  const killer = souls.reduce((a, s) => (!a || s.stats.kills > a.stats.kills ? s : a), null);
  const events = M.chronicle.slice(Math.max(0, j.chron0 - (150 - M.chronicle.length))).slice(-15).map((c) => `§8${c.y}§r ${c.t}`);
  const body =
    `§lПрошло ${j.years} ${j.years === 1 ? "год" : "лет"}§r (за ${fl((j.t1 - j.t0) / 1000)} сек)\n` +
    `Людей: ${j.pop0} → §b${M.souls.size}§r   Поколений: ${j.gen0} → §d${M.maxGen}\n` +
    `Родилось: ${M.births - j.births0}   Умерло: ${dd || "никто"}\n\n` +
    `§lНовое в мире:§r\n${newFirsts.length ? newFirsts.join("\n") : "§7ничего нового"}\n\n` +
    `§lСистемные команды открыто:§r ${M.cmds.filter((c) => c.found).length - j.cmds0 > 0 ? "§d" + (M.cmds.filter((c) => c.found).length - j.cmds0) + " новых!" : "нет новых"}\n` +
    (killer && killer.stats.kills ? `§cСамый опасный: ${killer.name} (убийств: ${killer.stats.kills})§r\n` : "") +
    `\n§lКакие люди живут:§r ${Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v}`).join(", ")}\n\n§lСобытия:§r\n${events.join("\n")}`;
  await show(p, new ActionFormData().title("§5Итоги прыжка").body(body).button("Понятно"));
}

async function peopleMenu(p, page = 0) {
  const g = toGrid(p.location);
  const list = [...M.souls.values()].sort((a, b) => (Math.abs(a.x - g.x) + Math.abs(a.z - g.z)) - (Math.abs(b.x - g.x) + Math.abs(b.z - g.z)));
  const shown = list.slice(page * 25, page * 25 + 25);
  const f = new ActionFormData().title(`§1Люди (${list.length})`).body("Ближайшие к тебе — первыми.");
  for (const s of shown) f.button(`§l${s.name}§r ${fl(s.age)} лет §8пок.${s.gen}\n§1${role(s)}`);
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
  const drives = Object.entries(DRIVE_RU).map(([k, n]) => `${n}: ${bar(g[k])}`).join("\n");
  const inv = Object.entries(s.inv).map(([k, n]) => `${ITEM_RU[k] || k} ×${n}`).join(", ") || "пусто";
  const knows = Object.keys(s.known).filter((k) => k.startsWith("r:")).length;
  const cmds = Object.keys(s.known).filter((k) => k.startsWith("cmd:")).map((k) => CMD_DEFS.find((d) => "cmd:" + d.id === k)?.name).filter(Boolean);
  const st = s.stats;
  const body =
    `§l${s.name}§r — ${fl(s.age)} лет, поколение ${s.gen}\n` +
    (s.parNames.length ? `Родители: ${s.parNames.join(" и ")}\n` : "§7Порождён миром§r\n") +
    `Кто он: §e${role(s)}§r (${describe(s)})\n` +
    `Здоровье: ${bar(s.hp / 20)}  Сытость: ${bar(1 - s.hunger)}\nБодрость: ${bar(1 - s.fatigue)}  Настроение: ${s.mood >= 0 ? "§a" : "§c"}${s.mood.toFixed(2)}§r\n\n` +
    `§dМысль: «${s.th}»§r\n\n` +
    `§lПривычки (чему научился):§r ${habits(s)}\n` +
    `§lСделал:§r детей ${st.kids}, подарков ${st.gifts}, убийств ${st.kills}, зверей ${st.beasts}, теней ${st.shades}, построил ${st.placed}, изобретений ${knows}` +
    (cmds.length ? `\n§dЗнает тайные слова: ${cmds.join(", ")}§r` : "") +
    `\n§lВ руках:§r ${inv}\n\n§lВрождённые влечения:§r\n${drives}\nСкорость обучения: ${bar(g.lr / 0.06)}  Непредсказуемость: ${bar(g.temp / 2.5)}\n\n` +
    `§lВоспоминания:§r\n${s.mem.slice().reverse().join("\n") || "§7пусто"}`;
  const r = await show(p, new ActionFormData().title(`§1Разум: ${s.name}`).body(body)
    .button("Обновить").button("§dИзвлечь разум в Кристалл Памяти").button("Код разума (перенос в другой мир)").button("Назад"));
  if (!r) return;
  if (r.selection === 0) return soulMenu(p, s);
  if (r.selection === 1) { if (!extractTo(p, s)) p.sendMessage("§cНужен пустой Кристалл Памяти в инвентаре."); return; }
  if (r.selection === 2) return exportMenu(p, s);
  return peopleMenu(p);
}

async function exportMenu(p, s) {
  const code = Store.exportCode(s);
  const f = new ModalFormData().title(`Код разума: ${s.name}`)
    .textField(`Скопируй весь текст из поля (${code.length} символов) и сохрани. В другом мире: Кристалл → Архив разумов → Вселить разум по коду.`, "", { defaultValue: code });
  await show(p, f);
}

async function worldMenu(p) {
  const firsts = Object.values(M.firsts).sort((a, b) => a.y - b.y).map((v) => `§8${v.y}§r ${v.t}`);
  const cmds = M.cmds.map((c) => { const d = CMD_DEFS.find((x) => x.id === c.id); return c.found ? `§d${d.name}§r «${c.seq.map((i) => M.syl[i]).join("-")}» — ${d.d} §8(${c.by}, ${c.y} г.)` : "§8??? — ещё не открыто"; });
  const deaths = Object.entries(M.deaths).map(([k, v]) => `${DEATH_RU[k] || k}: ${v}`).join(", ");
  const body =
    `Год §e${fl(M.year)}§r. Людей: ${M.souls.size}. Родилось за всё время: ${M.births}. Поколений: ${M.maxGen}.\n` +
    `Умерло: ${deaths || "никто"}\nЗверей: ${Z.beasts.length}, теней: ${Z.shades.length}, ягодных кустов: ${Z.bushes.size}, полей: ${Z.crops.size}\n` +
    `Генезис (мир сам порождает людей, пока их меньше 10): ${M.flags.noGenesis ? "§cвыкл" : "§aвкл"}§r\n\n` +
    `§lОткрытия людей:§r\n${firsts.join("\n") || "§7пока ничего"}\n\n§lТайные законы мира (системные команды):§r\n${cmds.join("\n")}`;
  const r = await show(p, new ActionFormData().title("§1Мир и открытия").body(body).button("Назад"));
  if (r) mainMenu(p);
}

async function langMenu(p) {
  const rows = M.syl.map((syl, i) => {
    const L = M.lang[i];
    if (!L || !L.n) return `§l«${syl}»§r — §7не звучало`;
    const top = Object.entries(L.c).sort((a, b) => b[1] - a[1])[0];
    const share = top ? top[1] / L.n : 0;
    const meaning = top && share > 0.5 && L.n > 40 ? `§aпохоже, значит: «${top[0]}» (${fl(share * 100)}%)` : top ? `§7чаще всего: ${top[0]} (${fl(share * 100)}%)` : "";
    return `§l«${syl}»§r — сказано ${L.n} раз. ${meaning}`;
  });
  const r = await show(p, new ActionFormData().title("§1Язык душ")
    .body("Души издают звуки. Значения никто не задавал. Если звук начинают говорить в одной и той же ситуации — это зарождение слова.\n\n" + rows.join("\n")).button("Назад"));
  if (r) mainMenu(p);
}

async function chronMenu(p) {
  const body = M.chronicle.slice().reverse().slice(0, 80).map((c) => `§8${c.y}§r ${c.t}`).join("\n") || "Пусто.";
  const r = await show(p, new ActionFormData().title("§1Летопись").body(body).button("Назад"));
  if (r) mainMenu(p);
}

async function sayMenu(p) {
  const f = new ActionFormData().title("§1Сказать слово").body("Люди рядом с тобой (до 8 блоков) услышат звук с неба. Что они с ним сделают — решат сами.");
  for (const s of M.syl) f.button(`«${s}»`);
  const r = await show(p, f);
  if (!r) return;
  const g = toGrid(p.location);
  let n = 0;
  for (const s of M.souls.values()) if (Math.abs(s.x - g.x) + Math.abs(s.z - g.z) <= 8) { s.heard = r.selection; s.heardAge = 0; s.heardFrom = -1; s.rAcc += 0.2 * s.ge.cur; s.th = `Голос с неба: «${M.syl[r.selection]}»?!`; n++; }
  p.sendMessage(n ? `§dТвой голос услышали: ${n}.` : "§7Рядом никого нет.");
}

async function archiveMenu(p) {
  const r = await show(p, new ActionFormData().title("§1Архив разумов")
    .body("Разум можно:\n• извлечь в §dКристалл Памяти§r (меню человека) и выпустить в другом месте, посмотрев на землю с кристаллом в руке;\n• выгрузить §lкодом§r и вселить в другом мире.\n\nВсё хранится в мире и переживает обновления аддона.")
    .button("Вселить разум по коду").button("Назад"));
  if (!r) return;
  if (r.selection === 1) return mainMenu(p);
  const m = await show(p, new ModalFormData().title("Вселить разум").textField("Вставь код разума (начинается с FL3:)", "FL3:..."));
  if (!m) return;
  try {
    const s = Store.importCode(String(m.formValues[0] || ""));
    const g = toGrid(p.location);
    const placed = founderAt(p.location, s.name);
    if (!placed) return;
    M.souls.delete(placed.id);
    s.x = placed.x; s.y = placed.y; s.z = placed.z;
    s.remember("Я очнулся в незнакомом мире. Что случилось?");
    s.th = "Где я?..";
    M.souls.set(s.id, s);
    p.sendMessage(`§aРазум ${s.name} вселён.`);
    void g;
  } catch (e) { p.sendMessage("§cНе получилось: " + e.message); }
}

async function settingsMenu(p) {
  const r = await show(p, new ActionFormData().title("§1Настройки")
    .button(`Мысли над головой: ${Store.UI.showThoughts ? "§aвкл" : "§cвыкл"}`)
    .button(`Генезис: ${M.flags.noGenesis ? "§cвыкл" : "§aвкл"}`)
    .button("Посадить человека здесь")
    .button("§6Переселить людей сюда")
    .button("Назад"));
  if (!r) return;
  if (r.selection === 0) { Store.UI.showThoughts = !Store.UI.showThoughts; return settingsMenu(p); }
  if (r.selection === 1) { M.flags.noGenesis = !M.flags.noGenesis; return settingsMenu(p); }
  if (r.selection === 2) { founderAt(p.location); return; }
  if (r.selection === 3) {
    const c = await show(p, new ActionFormData().title("Переселение").body("Мир душ будет создан заново вокруг тебя. Люди сохранят разум и память, но окажутся в незнакомом месте. Старые постройки останутся на прежнем месте.").button("§6Переселить").button("Отмена"));
    if (c?.selection === 0) startInit(p.location, { keepSouls: true });
    return;
  }
  mainMenu(p);
}

void W; void D; void world;
