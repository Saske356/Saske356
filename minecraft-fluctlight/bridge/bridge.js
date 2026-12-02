// =====================================================================
//  Мост «Флактлайт ↔ языковая модель» для телефона (Termux) или ПК.
//
//  Minecraft подключается к мосту командой /connect 127.0.0.1:8000.
//  Мост слышит твой чат, отдаёт его людям в игре (/scriptevent fl:say),
//  а жене — даёт разум: читает её состояние из игры, спрашивает модель
//  и возвращает её слова и решение (/scriptevent fl:wife {...}).
// =====================================================================
const fs = require("fs");
const path = require("path");
const { WebSocketServer } = require("ws");

const DIR = __dirname;
const cfg = JSON.parse(fs.readFileSync(path.join(DIR, "config.json"), "utf8"));
const PROMPT = fs.readFileSync(path.join(DIR, "wife_prompt.txt"), "utf8");
const MEM = path.join(DIR, "memory.json");
const PROVIDERS = {
  groq: { base: "https://api.groq.com/openai/v1", model: "llama-3.3-70b-versatile" },
  openrouter: { base: "https://openrouter.ai/api/v1", model: "meta-llama/llama-3.3-70b-instruct:free" },
  gemini: { base: "https://generativelanguage.googleapis.com/v1beta/openai", model: "gemini-2.0-flash" },
  ollama: { base: "http://127.0.0.1:11434/v1", model: "qwen2.5:3b" },
  llamacpp: { base: "http://127.0.0.1:8080/v1", model: "local" },
};
const prov = { ...(PROVIDERS[cfg.provider] || {}), ...(cfg.baseUrl ? { base: cfg.baseUrl } : {}), ...(cfg.model ? { model: cfg.model } : {}) };
const PORT = cfg.port || 8000;

let mem = { history: [], facts: [] };
try { mem = JSON.parse(fs.readFileSync(MEM, "utf8")); } catch { }
const saveMem = () => fs.writeFileSync(MEM, JSON.stringify(mem, null, 1));

const uuid = () => "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 3) | 8).toString(16); });
const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

// ---------------------------------------------------------------------
//  Связь с Minecraft
// ---------------------------------------------------------------------
let sock = null;
const pending = new Map();
function command(line) {
  return new Promise((resolve) => {
    if (!sock) return resolve(null);
    const id = uuid();
    const t = setTimeout(() => { pending.delete(id); resolve(null); }, 4000);
    pending.set(id, (body) => { clearTimeout(t); resolve(body); });
    sock.send(JSON.stringify({ header: { version: 1, requestId: id, messageType: "commandRequest", messagePurpose: "commandRequest" }, body: { version: 1, commandLine: line, origin: { type: "player" } } }));
  });
}
function subscribe(ev) {
  sock.send(JSON.stringify({ header: { version: 1, requestId: uuid(), messageType: "commandRequest", messagePurpose: "subscribe" }, body: { eventName: ev } }));
}

// Состояние жены: тег flctx|... на её теле
async function readWife() {
  const r = await command("tag @e[type=fl:fluctlight,tag=fl_wife,c=1] list");
  const m = r?.statusMessage?.match(/flctx\|[^,\n]*/);
  if (!m) return null;
  const st = {};
  for (const kv of m[0].split("|").slice(1)) { const i = kv.indexOf("="); st[kv.slice(0, i)] = kv.slice(i + 1); }
  return st;
}
const TR = ["страх", "любопытство", "общительность", "сочувствие", "вспыльчивость", "привязанность", "страстность", "трудолюбие"];
const TASK = ["ищет еду", "ест", "охотится", "рубит дерево", "добывает камень", "мастерит", "строит дом", "спит", "дерётся", "убегает", "идёт за мужем", "с детьми", "возится с полем", "ставит свет", "бродит по округе"];
const EV = { hug: "обнял тебя", kiss: "поцеловал тебя", love: "сказал, что любит тебя", gift: "сделал тебе подарок" };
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
  const lv = (v, a) => a[+v] || a[0];
  const hr = st.hr === undefined ? null : +st.hr;
  const tod = hr === null ? "" : hr < 5 ? "глубокая ночь" : hr < 9 ? "утро" : hr < 17 ? "день" : hr < 21 ? "вечер" : "ночь";
  const ord = { stay: "ты стоишь на месте и ждёшь, как он просил", follow: "ты идёшь за мужем, как он просил", sleep: "ты отдыхаешь, как он просил", family: "ты с детьми, как он просил" }[st.ord];
  const ago = +st.ago || 0;
  const when = (s) => (s < 60 ? Math.round(s) + " сек" : Math.round(s / 60) + " мин") + " назад";
  const lastS = EV[st.last] ? `муж ${EV[st.last]} (${ago < 15 ? "только что" : when(ago)})` : "";
  const evs = (st.ev && st.ev !== "-" ? st.ev.split(";") : []).map((x) => x.split(":")).filter((x) => EV[x[0]] && +x[1] > ago + 1).map((x) => `${EV[x[0]]} (${when(+x[1])})`);
  const parts = [
    `тебе ${st.age} лет`,
    lv(st.hun, ["ты сыта", "немного хочется есть", "ты голодна", "ты очень голодна, сводит живот"]),
    lv(st.fat, ["ты бодра", "немного устала", "устала", "валишься с ног"]),
    +st.hp < 8 ? "тебе больно, ты ранена" : +st.hp < 15 ? "немного побаливает тело" : "тело здорово",
    +st.preg ? `ты беременна, ${st.preg}-й месяц` : "",
    +st.kids ? `детей: ${st.kids}` : "детей пока нет",
    +st.near <= 3 ? "муж совсем рядом" : +st.near <= 16 ? "муж неподалёку" : "мужа рядом нет, ты его не видишь",
    tod ? `сейчас ${tod}${/ночь/.test(tod) ? ", темно" : ""}` : +st.night ? "сейчас ночь, темно" : "сейчас день",
    +st.home ? "у вас есть жилище" : "своего жилища пока нет",
    st.bed !== undefined ? (+st.bed >= 0 ? `кровать рядом (шагов: ${st.bed})` : "кровати поблизости нет") : "",
    ord || (st.task >= 0 ? `ты сейчас ${TASK[st.task] || "занята своим"}` : ""),
    lastS,
    evs.length ? "перед этим муж " + evs.join(", ") : "",
    feelings(st),
    +st.mood > 0.05 ? "на душе хорошо" : +st.mood < -0.05 ? "на душе тяжело" : "",
  ];
  return parts.filter(Boolean).join("; ") + ".";
}
const traits = (st) => (st.tr || "55555555").split("").map((d, i) => `${TR[i]} ${d}`).join(", ");

// ---------------------------------------------------------------------
//  Контракт ответа (тот же, что в пакете «Разум жены (сервер)»)
// ---------------------------------------------------------------------
const ACTIONS = ["none", "follow", "stay", "come", "bed", "sleep", "kiss", "hug", "look", "sit", "stand", "eat", "forage", "hunt", "build", "chop", "mine", "craft", "farm", "explore", "family", "flee", "fight", "free"];
const normDo = (d) => { const x = String(d ?? "").toLowerCase().replace(/[^a-z]/g, ""); return ACTIONS.includes(x) ? x : "none"; };
// первый целый {...} из ответа; терпит ```json, лишний текст, скобки внутри строк, обрезанный JSON
function extractJson(text) {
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
  const g = (k) => { const m = t.match(new RegExp('"' + k + '"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)', "s")); return m ? m[1].replace(/\\n/g, " ").replace(/\\"/g, '"').replace(/\\\\/g, "\\") : null; };
  const say = g("say");
  return say !== null ? { say, do: g("do") ?? "none", remember: g("remember") ?? "", intimate: g("intimate") === true || g("intimate") === "true" } : null;
}
const normalize = (o) => ({
  say: String(o?.say ?? "").replace(/\s+/g, " ").trim().slice(0, 300),
  do: normDo(o?.do),
  remember: String(o?.remember ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
  intimate: o?.intimate === true || o?.intimate === "true",
});

// ---------------------------------------------------------------------
//  Языковая модель
// ---------------------------------------------------------------------
async function callModel(messages, strict) {
  const body = { model: prov.model, messages, temperature: strict ? 0.6 : (cfg.temperature ?? 0.85), max_tokens: 250 };
  if (!strict && cfg.penalties !== false) { body.frequency_penalty = 0.6; body.presence_penalty = 0.3; }
  const res = await fetch(prov.base + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: "Bearer " + cfg.apiKey } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`модель ответила ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const text = j.choices?.[0]?.message?.content || "";
  const o = extractJson(text);
  if (!o) throw new Error("ответ без JSON: " + String(text).slice(0, 120));
  return normalize(o);
}
async function ask(st, heard) {
  const sys = PROMPT.replaceAll("{name}", st.n).replaceAll("{chief}", cfg.chiefName || "Вождь")
    .replace("{traits}", () => traits(st)).replace("{state}", () => describe(st)).replace("{facts}", () => mem.facts.slice(-20).join("; ") || "пока ничего");
  const n = cfg.historySize || 40;
  const messages = [{ role: "system", content: sys }, ...mem.history.slice(-n), { role: "user", content: heard }];
  let out;
  try { out = await callModel(messages, false); }
  catch (e) {
    log("повтор после сбоя:", e.message);
    out = await callModel([...messages, { role: "system", content: 'Ответь одной строкой JSON: {"say": "...", "do": "none", "remember": ""}. Больше ничего.' }], true);
  }
  mem.history.push({ role: "user", content: heard }, { role: "assistant", content: JSON.stringify({ say: out.say, do: out.do }) });
  if (mem.history.length > 40) mem.history.splice(0, mem.history.length - 40);
  if (out.remember) mem.facts.push(out.remember.slice(0, 120));
  if (mem.facts.length > 60) mem.facts.splice(0, mem.facts.length - 60);
  saveMem();
  return out;
}
let busy = false;
async function wifeHears(text, who) {
  if (busy) return;
  busy = true;
  try {
    const st = await readWife();
    if (!st) { log("жена не найдена в игре (она далеко или ещё не появилась)"); return; }
    if (+st.near > (cfg.hearDistance || 16) && !text.toLowerCase().includes(st.n.toLowerCase())) return; // не слышит
    const heard = `${who === "self" ? "" : (cfg.chiefName || "Вождь") + " говорит тебе: "}${text}`;
    const t0 = Date.now();
    const out = await ask(st, heard);
    const payload = JSON.stringify({ say: out.say || "", do: out.do || "none", remember: out.remember || "", intimate: out.intimate === true });
    // «печатает»: ответ приходит не мгновенно (0.8–3 с)
    const wait = out.say ? Math.min(3000, Math.max(800, 400 + out.say.length * 30)) - (Date.now() - t0) : 0;
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    await command("scriptevent fl:wife " + payload);
    log(`${st.n}: ${out.say} [${out.do}]`);
  } catch (e) { log("ошибка:", e.message); } finally { busy = false; }
}

// ---------------------------------------------------------------------
//  Сервер
// ---------------------------------------------------------------------
const wss = new WebSocketServer({ port: PORT });
log(`Мост запущен. В Minecraft (с включёнными читами) напиши: /connect 127.0.0.1:${PORT}`);
log(`Модель: ${cfg.provider} / ${prov.model}`);
wss.on("connection", (ws) => {
  sock = ws;
  log("Minecraft подключился.");
  subscribe("PlayerMessage");
  command(`tellraw @a {"rawtext":[{"text":"§a[Мост] Разум жены подключён."}]}`);
  ws.on("message", (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const h = msg.header || {};
    if (h.messagePurpose === "commandResponse") { const f = pending.get(h.requestId); if (f) { pending.delete(h.requestId); f(msg.body); } return; }
    if (h.eventName !== "PlayerMessage" && msg.body?.eventName !== "PlayerMessage") return;
    const b = msg.body?.properties || msg.body || {};
    if ((b.type || b.MessageType) !== "chat") return;
    const text = String(b.message || b.Message || "").trim();
    const sender = b.sender || b.Sender || "";
    if (!text || text.startsWith("/") || text.startsWith("<")) return;
    // твоя речь — всем людям рядом в игре (они слышат звуки и учатся их понимать)
    command("scriptevent fl:say " + text.slice(0, 200));
    // и жене — её разум ответит
    wifeHears(text, sender);
  });
  ws.on("close", () => { if (sock === ws) sock = null; log("Minecraft отключился."); });
});
// иногда жена заговаривает сама, если ты рядом
setInterval(async () => {
  if (!sock || busy || Math.random() > (cfg.spontaneous ?? 0.25)) return;
  const st = await readWife();
  if (!st || +st.near > 8) return;
  wifeHears("(Муж рядом и молчит. Скажи ему что-нибудь, если хочется, — о том, что сейчас чувствуешь или видишь. Если не хочется — промолчи: say пустая строка.)", "self");
}, (cfg.spontaneousEverySec || 120) * 1000);
