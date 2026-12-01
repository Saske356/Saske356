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
function describe(st) {
  const lv = (v, a) => a[+v] || a[0];
  const parts = [
    `тебе ${st.age} лет`,
    lv(st.hun, ["ты сыта", "немного хочется есть", "ты голодна", "ты очень голодна, сводит живот"]),
    lv(st.fat, ["ты бодра", "немного устала", "устала", "валишься с ног"]),
    +st.hp < 8 ? "тебе больно, ты ранена" : +st.hp < 15 ? "немного побаливает тело" : "тело здорово",
    +st.preg ? `ты беременна, ${st.preg}-й месяц` : "",
    +st.kids ? `детей: ${st.kids}` : "детей пока нет",
    +st.near <= 3 ? "муж совсем рядом" : +st.near <= 16 ? "муж неподалёку" : "мужа рядом нет, ты его не видишь",
    +st.night ? "сейчас ночь, темно" : "сейчас день",
    +st.home ? "у вас есть жилище" : "своего жилища пока нет",
    st.task >= 0 ? `ты сейчас ${TASK[st.task] || "занята своим"}` : "",
    +st.mood > 0.05 ? "на душе хорошо" : +st.mood < -0.05 ? "на душе тяжело" : "",
  ];
  return parts.filter(Boolean).join("; ") + ".";
}
const traits = (st) => (st.tr || "55555555").split("").map((d, i) => `${TR[i]} ${d}`).join(", ");

// ---------------------------------------------------------------------
//  Языковая модель
// ---------------------------------------------------------------------
async function ask(st, heard) {
  const sys = PROMPT.replaceAll("{name}", st.n).replaceAll("{chief}", cfg.chiefName || "Вождь")
    .replace("{traits}", traits(st)).replace("{state}", describe(st)).replace("{facts}", mem.facts.slice(-20).join("; ") || "пока ничего");
  const messages = [{ role: "system", content: sys }, ...mem.history.slice(-cfg.historySize || -20), { role: "user", content: heard }];
  const res = await fetch(prov.base + "/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: "Bearer " + cfg.apiKey } : {}) },
    body: JSON.stringify({ model: prov.model, messages, temperature: cfg.temperature ?? 0.9, max_tokens: 220 }),
  });
  if (!res.ok) throw new Error(`модель ответила ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  const text = j.choices?.[0]?.message?.content || "";
  const m = text.match(/\{[\s\S]*\}/);
  let out;
  try { out = JSON.parse(m ? m[0] : text); } catch { out = { say: text.replace(/[{}"]/g, "").trim(), do: "none" }; }
  mem.history.push({ role: "user", content: heard }, { role: "assistant", content: JSON.stringify(out) });
  if (mem.history.length > 60) mem.history.splice(0, mem.history.length - 60);
  if (out.remember) mem.facts.push(String(out.remember).slice(0, 120));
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
    const out = await ask(st, heard);
    const payload = JSON.stringify({ say: out.say || "", do: out.do || "none", remember: out.remember || "" });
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
