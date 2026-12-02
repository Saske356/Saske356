// =====================================================================
//  Разум жены на сервере. Основной аддон присылает /scriptevent fl:ask
//  с её состоянием и тем, что она услышала; этот пакет спрашивает
//  языковую модель и возвращает ответ /scriptevent fl:wife {...}.
//  Работает только на Bedrock Dedicated Server (модуль server-net).
// =====================================================================
import { world, system } from "@minecraft/server";
import { http, HttpRequest, HttpRequestMethod, HttpHeader } from "@minecraft/server-net";
import { variables } from "@minecraft/server-admin";
import { PROMPT } from "./prompt.js";
import { EMBED_KEY } from "./key.js";

const v = (k, d) => { try { return variables.get(k) ?? d; } catch { return d; } };
const BASE = () => v("llm_base_url", "https://api.groq.com/openai/v1");
const MODEL = () => v("llm_model", "llama-3.3-70b-versatile");
const KEY = () => v("groq_api_key", "") || EMBED_KEY;
const CHIEF = () => v("chief_name", "Вождь");

let mem = { history: [], facts: [] };
try { mem = JSON.parse(world.getDynamicProperty("fln:mem") || "null") || mem; } catch { }
if (!Array.isArray(mem.history)) mem.history = [];
if (!Array.isArray(mem.facts)) mem.facts = [];
const HIST_MAX = 40; // 20 реплик с каждой стороны
// Хранилище мира ограничено: ужимаем память, а не режем JSON посередине
const saveMem = () => {
  try {
    const o = { history: mem.history.slice(-HIST_MAX), facts: mem.facts.slice(-50) };
    let t = JSON.stringify(o);
    while (t.length > 30000 && (o.history.length > 4 || o.facts.length > 5)) { if (o.history.length > 4) o.history.splice(0, 2); else o.facts.shift(); t = JSON.stringify(o); }
    world.setDynamicProperty("fln:mem", t);
  } catch { }
};

// Допустимые действия: контракт с основным аддоном (wifeAct)
export const ACTIONS = ["none", "follow", "stay", "come", "bed", "sleep", "kiss", "hug", "look", "sit", "stand", "eat", "forage", "hunt", "build", "chop", "mine", "craft", "farm", "explore", "family", "flee", "fight", "free"];
const normDo = (d) => { const x = String(d ?? "").toLowerCase().replace(/[^a-z]/g, ""); return ACTIONS.includes(x) ? x : "none"; };

// Достаёт первый целый {...} из ответа модели: терпит ```json ограждения, лишний текст до и после, скобки внутри строк
export function extractJson(text) {
  const t = String(text ?? "").replace(/```(?:json)?/gi, "");
  for (let i = t.indexOf("{"); i >= 0; i = t.indexOf("{", i + 1)) {
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < t.length; j++) {
      const c = t[j];
      if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        try { const o = JSON.parse(t.slice(i, j + 1)); if (o && typeof o === "object" && !Array.isArray(o)) return o; } catch { }
        break;
      }
    }
  }
  // JSON сломан (обрезан, лишние кавычки) — хотя бы вытащим поля руками
  const g = (k) => { const m = t.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)', "s")); return m ? m[1].replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : null; };
  const say = g("say");
  if (say !== null) return { say, do: g("do") ?? "none", remember: g("remember") ?? "" };
  return null;
}
// Приводит ответ к контракту: say — строка, do — из списка, remember — короткая строка
export function normalize(o) {
  return {
    say: String(o?.say ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
    do: normDo(o?.do),
    remember: String(o?.remember ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
    intimate: o?.intimate === true || o?.intimate === "true",
  };
}

const TR = ["страх", "любопытство", "общительность", "сочувствие", "вспыльчивость", "привязанность", "страстность", "трудолюбие"];
const TASK = ["ищет еду", "ест", "охотится", "рубит дерево", "добывает камень", "мастерит", "строит дом", "спит", "дерётся", "убегает", "идёт за мужем", "с детьми", "возится с полем", "ставит свет", "бродит по округе"];
const EV = { hug: "обнял тебя", kiss: "поцеловал тебя", love: "сказал, что любит тебя", gift: "сделал тебе подарок" };
function parse(ctx) { const st = {}; for (const kv of ctx.split("|").slice(1)) { const i = kv.indexOf("="); if (i > 0) st[kv.slice(0, i)] = kv.slice(i + 1); } return st; }
// Чувства к мужу: обида (rs), любовь (lv), ревность и знание об измене (jl: 1 подозревает, 2 знает, 3 простила)
function feelings(st) {
  const L = +st.lv || 0, R = +st.rs || 0, J = +st.jl || 0, oth = st.oth && st.oth !== "-" ? st.oth : "другой женщиной";
  const out = [];
  if (R >= 70) out.push("ты очень сильно обижена на мужа: не хочешь ласк и близости, отвечаешь холодно и коротко, можешь отказаться идти с ним или выполнять просьбы");
  else if (R >= 45) out.push("ты обижена на мужа: холодна, отказываешь в поцелуях, объятиях и близости, пока он не извинится");
  else if (R >= 22) out.push("ты слегка дуешься на мужа");
  else if (L >= 60) out.push("ты по-прежнему нежно и глубоко любишь мужа");
  else if (L < 25) out.push("твоя любовь к мужу остыла от невнимания");
  if (J === 2) out.push(`ты знаешь, что муж изменил тебе с ${oth} (раз: ${st.aff || 1}). Тебе больно, ты ревнуешь, можешь укорять и расспрашивать. Прощаешь медленно: помогают честное «прости», внимание и забота, а подарки одни прощения не покупают. Повторную измену прощать ещё труднее. ${oth} тебе неприятна. Ты никому не причинишь вреда и не уйдёшь навсегда`);
  else if (J === 1) out.push("ты подозреваешь, что у мужа кто-то есть, и ревнуешь: осторожно расспрашиваешь, где он был и с кем");
  else if (J === 3) out.push(`ты простила мужу измену с ${oth}, но помнишь о ней, и иногда старая боль возвращается`);
  return out.join("; ");
}
function describe(st) {
  const lv = (x, a) => a[+x] || a[0];
  const hr = st.hr === undefined ? null : +st.hr;
  const tod = hr === null ? "" : hr < 5 ? "глубокая ночь" : hr < 9 ? "утро" : hr < 17 ? "день" : hr < 21 ? "вечер" : "ночь";
  const ord = { stay: "ты стоишь на месте и ждёшь, как он просил", follow: "ты идёшь за мужем, как он просил", sleep: "ты отдыхаешь, как он просил", family: "ты с детьми, как он просил" }[st.ord];
  const ago = +st.ago || 0;
  const when = (s) => (s < 60 ? Math.round(s) + " сек" : Math.round(s / 60) + " мин") + " назад";
  const lastS = EV[st.last] ? `муж ${EV[st.last]} (${ago < 15 ? "только что" : when(ago)})` : "";
  const evs = (st.ev && st.ev !== "-" ? st.ev.split(";") : []).map((x) => x.split(":")).filter((x) => EV[x[0]] && +x[1] > ago + 1).map((x) => `${EV[x[0]]} (${when(+x[1])})`);
  return [
    `тебе ${st.age} лет`,
    lv(st.hun, ["ты сыта", "немного хочется есть", "ты голодна", "ты очень голодна, сводит живот"]),
    lv(st.fat, ["ты бодра", "немного устала", "устала", "валишься с ног"]),
    +st.hp < 8 ? "тебе больно, ты ранена" : +st.hp < 15 ? "немного побаливает тело" : "тело здорово",
    +st.preg ? `ты беременна, ${st.preg}-й месяц` : "",
    +st.kids ? `детей: ${st.kids}` : "детей пока нет",
    +st.near <= 3 ? "муж совсем рядом" : +st.near <= 16 ? "муж неподалёку" : "мужа рядом нет",
    tod ? `сейчас ${tod}${/ночь/.test(tod) ? ", темно" : ""}` : +st.night ? "сейчас ночь, темно" : "сейчас день",
    +st.home ? "у вас есть жилище" : "своего жилища пока нет",
    st.bed !== undefined ? (+st.bed >= 0 ? `кровать рядом (шагов: ${st.bed})` : "кровати поблизости нет") : "",
    ord || (+st.task >= 0 ? `ты сейчас ${TASK[+st.task] || "занята своим"}` : ""),
    lastS,
    evs.length ? "перед этим муж " + evs.join(", ") : "",
    feelings(st),
  ].filter(Boolean).join("; ") + ".";
}
const traits = (st) => (st.tr || "55555555").split("").map((d, i) => `${TR[i]} ${d}`).join(", ");

// Самопроверка при запуске: пакет загружен? ключ есть? интернет до модели есть?
let checked = false;
function selfCheck(tell) {
  if (!KEY()) { tell("§c[Разум жены] Пакет загружен, но ключа нет."); return; }
  const req = new HttpRequest(BASE() + "/models");
  req.method = HttpRequestMethod.Get;
  req.headers = [new HttpHeader("Authorization", "Bearer " + KEY())];
  req.timeout = 15;
  http.request(req).then((res) => {
    if (res.status === 200) tell("§a[Разум жены] Подключён: связь с ИИ есть. Говори с ней.");
    else if (res.status === 401) tell("§c[Разум жены] Ключ не подходит (401). Нужен новый ключ Groq.");
    else tell(`§c[Разум жены] ИИ ответил ошибкой ${res.status}.`);
  }).catch((e) => tell("§c[Разум жены] Сервер не может выйти в интернет: " + e));
}
system.runInterval(() => {
  if (checked || !world.getAllPlayers().length) return;
  checked = true;
  selfCheck((t) => world.sendMessage(t));
}, 100);

let busy = false, queued = null;
const post = (messages, strict) => {
  const req = new HttpRequest(BASE() + "/chat/completions");
  req.method = HttpRequestMethod.Post;
  const body = { model: MODEL(), messages, temperature: strict ? 0.6 : 0.85, max_tokens: 250 };
  if (!strict) { body.frequency_penalty = 0.6; body.presence_penalty = 0.3; body.response_format = { type: "json_object" }; }
  req.body = JSON.stringify(body);
  req.headers = [new HttpHeader("Content-Type", "application/json"), new HttpHeader("Authorization", "Bearer " + KEY())];
  req.timeout = 25;
  return http.request(req);
};
// Один запрос к модели и разбор ответа; null — если ответ непригоден
async function tryOnce(messages, strict) {
  try {
    const res = await post(messages, strict);
    if (res.status !== 200) { console.warn("LLM " + res.status + ": " + String(res.body).slice(0, 200)); return null; }
    const text = JSON.parse(res.body).choices?.[0]?.message?.content || "";
    const j = extractJson(text);
    if (j) return normalize(j);
    console.warn("LLM ответ без JSON: " + String(text).slice(0, 120));
    return null;
  } catch (err) { console.warn("LLM запрос не удался: " + err); return null; }
}
async function think(q) {
  const st = parse(q.ctx || "");
  const sys = PROMPT.replaceAll("{name}", st.n || "жена").replaceAll("{chief}", CHIEF())
    .replace("{traits}", () => traits(st)).replace("{state}", () => describe(st)).replace("{facts}", () => mem.facts.slice(-20).join("; ") || "пока ничего");
  const heard = String(q.heard ?? "").slice(0, 400);
  const messages = [{ role: "system", content: sys }, ...mem.history.slice(-HIST_MAX), { role: "user", content: heard }];
  const t0 = Date.now();
  let out = await tryOnce(messages, false);
  if (!out) out = await tryOnce([...messages, { role: "system", content: 'Ответь одной строкой JSON: {"say": "...", "do": "none", "remember": ""}. Больше ничего.' }], true);
  if (!out) return; // лучше промолчать, чем сказать бессмыслицу
  mem.history.push({ role: "user", content: heard }, { role: "assistant", content: JSON.stringify({ say: out.say, do: out.do }) });
  if (mem.history.length > HIST_MAX) mem.history.splice(0, mem.history.length - HIST_MAX);
  if (out.remember) { mem.facts.push(out.remember.slice(0, 120)); if (mem.facts.length > 50) mem.facts.shift(); }
  saveMem();
  const payload = JSON.stringify({ say: out.say, do: out.do, remember: out.remember, intimate: out.intimate === true, src: "net" });
  // «печатает»: ответ приходит не мгновенно (0.8–3 с), время ожидания модели засчитывается
  const target = out.say ? Math.min(3000, Math.max(800, 400 + out.say.length * 30)) : 0;
  const ticks = Math.max(0, Math.round((target - (Date.now() - t0)) / 50));
  system.runTimeout(() => { try { world.getDimension("overworld").runCommand("scriptevent fl:wife " + payload); } catch (err) { console.warn("fl:wife " + err); } }, ticks);
}
async function drain(q) {
  busy = true;
  try { await think(q); } catch (e) { console.warn("Разум жены: " + e); }
  busy = false;
  if (queued) { const n = queued; queued = null; drain(n); }
}
system.afterEvents.scriptEventReceive.subscribe((e) => {
  if (e.id === "fl:ping") { system.run(() => { try { world.getDimension("overworld").runCommand("scriptevent fl:pong " + (KEY() ? "key" : "nokey")); } catch { } }); selfCheck((t) => world.sendMessage(t)); return; }
  if (e.id === "fl:reset") { mem = { history: [], facts: [] }; saveMem(); return; }
  if (e.id !== "fl:ask") return;
  let q; try { q = JSON.parse(e.message); } catch { return; }
  if (!KEY()) { world.sendMessage("§c[Разум жены] Нет ключа."); return; }
  if (busy) { queued = q; return; } // пока думает — не теряем последнюю фразу мужа
  drain(q);
});
