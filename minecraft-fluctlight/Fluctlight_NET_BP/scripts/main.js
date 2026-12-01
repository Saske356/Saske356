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
const saveMem = () => { try { world.setDynamicProperty("fln:mem", JSON.stringify(mem).slice(0, 30000)); } catch { } };

const TR = ["страх", "любопытство", "общительность", "сочувствие", "вспыльчивость", "привязанность", "страстность", "трудолюбие"];
const TASK = ["ищет еду", "ест", "охотится", "рубит дерево", "добывает камень", "мастерит", "строит дом", "спит", "дерётся", "убегает", "идёт за мужем", "с детьми", "возится с полем", "ставит свет", "бродит по округе"];
function parse(ctx) { const st = {}; for (const kv of ctx.split("|").slice(1)) { const i = kv.indexOf("="); st[kv.slice(0, i)] = kv.slice(i + 1); } return st; }
function describe(st) {
  const lv = (x, a) => a[+x] || a[0];
  return [
    `тебе ${st.age} лет`,
    lv(st.hun, ["ты сыта", "немного хочется есть", "ты голодна", "ты очень голодна, сводит живот"]),
    lv(st.fat, ["ты бодра", "немного устала", "устала", "валишься с ног"]),
    +st.hp < 8 ? "тебе больно, ты ранена" : +st.hp < 15 ? "немного побаливает тело" : "тело здорово",
    +st.preg ? `ты беременна, ${st.preg}-й месяц` : "",
    +st.kids ? `детей: ${st.kids}` : "детей пока нет",
    +st.near <= 3 ? "муж совсем рядом" : +st.near <= 16 ? "муж неподалёку" : "мужа рядом нет",
    +st.night ? "сейчас ночь, темно" : "сейчас день",
    +st.home ? "у вас есть жилище" : "своего жилища пока нет",
    +st.task >= 0 ? `ты сейчас ${TASK[+st.task] || "занята своим"}` : "",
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
let busy = false;
system.afterEvents.scriptEventReceive.subscribe((e) => {
  if (e.id === "fl:ping") { system.run(() => { try { world.getDimension("overworld").runCommand("scriptevent fl:pong " + (KEY() ? "key" : "nokey")); } catch { } }); selfCheck((t) => world.sendMessage(t)); return; }
  if (e.id === "fl:reset") { mem = { history: [], facts: [] }; saveMem(); return; }
  if (e.id !== "fl:ask" || busy) return;
  let q; try { q = JSON.parse(e.message); } catch { return; }
  if (!KEY()) { world.sendMessage("§c[Разум жены] Нет ключа."); return; }
  const st = parse(q.ctx || "");
  const sys = PROMPT.replaceAll("{name}", st.n || "жена").replaceAll("{chief}", CHIEF())
    .replace("{traits}", traits(st)).replace("{state}", describe(st)).replace("{facts}", mem.facts.slice(-20).join("; ") || "пока ничего");
  const messages = [{ role: "system", content: sys }, ...mem.history.slice(-16), { role: "user", content: q.heard }];
  const req = new HttpRequest(BASE() + "/chat/completions");
  req.method = HttpRequestMethod.Post;
  req.body = JSON.stringify({ model: MODEL(), messages, temperature: 0.9, max_tokens: 220 });
  req.headers = [new HttpHeader("Content-Type", "application/json"), new HttpHeader("Authorization", "Bearer " + KEY())];
  req.timeout = 25;
  busy = true;
  http.request(req).then((res) => {
    busy = false;
    if (res.status !== 200) { console.warn("LLM " + res.status + ": " + String(res.body).slice(0, 200)); return; }
    const text = JSON.parse(res.body).choices?.[0]?.message?.content || "";
    const m = text.match(/\{[\s\S]*\}/);
    let out; try { out = JSON.parse(m ? m[0] : text); } catch { out = { say: text.replace(/[{}"]/g, "").trim(), do: "none" }; }
    mem.history.push({ role: "user", content: q.heard }, { role: "assistant", content: JSON.stringify(out) });
    if (mem.history.length > 40) mem.history.splice(0, mem.history.length - 40);
    if (out.remember) { mem.facts.push(String(out.remember).slice(0, 120)); if (mem.facts.length > 50) mem.facts.shift(); }
    saveMem();
    const payload = JSON.stringify({ say: String(out.say || "").slice(0, 300), do: out.do || "none", remember: String(out.remember || "").slice(0, 80), src: "net" });
    system.run(() => { try { world.getDimension("overworld").runCommand("scriptevent fl:wife " + payload); } catch (err) { console.warn("fl:wife " + err); } });
  }).catch((err) => { busy = false; console.warn("LLM запрос не удался: " + err); });
});
