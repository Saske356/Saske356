// Слышит обычный чат (бета-функция игры) и передаёт слова основному аддону Флактлайт.
import { world, system } from "@minecraft/server";
world.afterEvents.chatSend.subscribe((e) => {
  const text = String(e.message || "").replace(/[\r\n]+/g, " ").trim();
  if (!text || text.startsWith("/")) return;
  const p = e.sender;
  system.run(() => { try { p.runCommand("scriptevent fl:say " + text); } catch { try { world.getDimension("overworld").runCommand("scriptevent fl:say " + text); } catch { } } });
});
