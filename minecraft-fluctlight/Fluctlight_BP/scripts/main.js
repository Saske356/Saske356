// =====================================================================
//  Флактлайт: искусственные души с нуля.
//  Точка входа: циклы, события мира, кристаллы.
// =====================================================================
import { world, system, ItemStack } from "@minecraft/server";
import { Z, set, fromReal, inside, T } from "./grid.js";
import { M, hooks, front } from "./soul.js";
import * as Store from "./store.js";
import { RT, tick, toGrid, releaseFrom, extractTo, upgradeLaws, SOUL } from "./live.js";
import { mainMenu, soulMenu, jumpReport } from "./ui.js";
import { translate, sounds } from "./lang.js";

let loaded = false, lastChat = 0;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

hooks.onChronicle = (text, loud) => { if (loud && !RT.jump) world.sendMessage("§b[Летопись] §f" + text); };
hooks.onJumpDone = (j) => system.run(() => jumpReport(j));

// Речь душ: переводим их звуки по наблюдаемым значениям и пишем в чат, если рядом есть игрок
hooks.onUtter = (s, utt) => {
  if (RT.jump || !Store.UI.chatSpeech || RT.tick - lastChat < 40) return;
  const r = RT.ents.get(s.id);
  if (!r || !world.getAllPlayers().some((p) => dist(p.location, r.e.location) < 24)) return;
  const t = translate(utt);
  if (!t) return;
  lastChat = RT.tick;
  const [fx, , fz] = front(s);
  const to = [...M.souls.values()].find((o) => o !== s && o.x === fx && o.z === fz);
  world.sendMessage(`§e${s.name}${to ? `§7 → ${to.name}` : ""}§f: ${t} §8«${sounds(utt)}»`);
};

// Душа ударила Бога (игрока)
hooks.onHitGod = (s, god, dmg) => {
  const r = RT.ents.get(s.id);
  try { god.p.applyDamage(Math.max(1, dmg * 0.5), r ? { cause: "entityAttack", damagingEntity: r.e } : { cause: "entityAttack" }); } catch { }
};
// Душа ударила настоящего моба
hooks.onHitMob = (s, mob, dmg) => {
  const r = RT.ents.get(s.id);
  try { mob.e.applyDamage(dmg * 1.5, r ? { cause: "entityAttack", damagingEntity: r.e } : { cause: "entityAttack" }); } catch { }
};
hooks.onCommand = (s, c, words) => {
  if (c.id === "call") {
    if (RT.jump) M.events.push(`${s.name}: «${words}»`);
    else world.sendMessage(`§d[Зов из мира душ] §f${s.name}: «${words}»`);
    M.flags.contact = (M.flags.contact || 0) + 1;
  }
  if (c.id === "world") {
    M.flags.hacked = (M.flags.hacked || 0) + 1;
    try {
      world.getDimension("overworld").setWeather(["Clear", "Rain", "Thunder"][Math.floor(Math.random() * 3)]);
      world.setTimeOfDay(Math.floor(Math.random() * 24000));
    } catch { }
    if (!RT.jump) world.sendMessage(`§c[Взлом мира] §f${s.name} произнёс «${words}» — и мир снаружи изменился.`);
  }
};

system.runInterval(() => {
  try {
    if (!loaded) { loaded = true; if (Store.loadAll()) upgradeLaws(); }
    tick();
  } catch (e) { console.warn("fl: " + e + "\n" + (e?.stack || "")); }
}, 1);

// --- игрок меняет блоки в мире душ ---
function inZone(l) { if (!Z.ready) return null; const g = toGrid(l); return inside(g.x, g.y, g.z) ? g : null; }
world.afterEvents.playerBreakBlock.subscribe((ev) => { const g = inZone(ev.block.location); if (g) set(g.x, g.y, g.z, T.AIR, true); });
world.afterEvents.playerPlaceBlock.subscribe((ev) => { const g = inZone(ev.block.location); if (g) set(g.x, g.y, g.z, fromReal(ev.block.typeId), true); });

// --- кто-то ранил тело души: Бог, чудовище, стрела... ---
world.afterEvents.entityHurt.subscribe((ev) => {
  const e = ev.hurtEntity;
  if (e?.typeId !== SOUL) return;
  const sid = e.getDynamicProperty("fl3:id");
  const s = M.souls.get(sid);
  try { e.getComponent("minecraft:health").resetToMaxValue(); } catch { }
  if (!s) return;
  const by = ev.damageSource?.damagingEntity;
  if (by?.typeId === SOUL) return; // удары душ друг другу уже посчитаны в их мире
  const isGod = by?.typeId === "minecraft:player";
  const cause = isGod ? "observer" : by ? "monster" : "unknown";
  s.hurt(ev.damage, null, cause);
  s.lastAttacker = isGod ? "god" : by ? "monster" : null;
  s.th = isGod ? "Бог ударил меня!" : by ? "Чудовище напало!" : "Больно!";
  s.remember(isGod ? "Меня ударил Бог." : by ? "На меня напало чудовище." : "Мне было больно.");
});

// --- кристаллы ---
world.afterEvents.itemUse.subscribe((ev) => {
  const p = ev.source, it = ev.itemStack;
  if (!it) return;
  if (it.typeId === "fl:observer_crystal") {
    system.run(() => { const looked = lookedSoul(p); if (looked) soulMenu(p, looked); else mainMenu(p); });
  } else if (it.typeId === "fl:memory_shard") {
    system.run(() => {
      const slot = p.selectedSlotIndex;
      const cur = p.getComponent("minecraft:inventory").container.getItem(slot);
      if (!cur) return;
      if (cur.getDynamicProperty("fl3:mind")) releaseFrom(p, cur, slot);
      else {
        const s = lookedSoul(p);
        if (s) { if (!extractTo(p, s)) p.sendMessage("§cНе получилось извлечь разум."); }
        else p.sendMessage("§7Посмотри на человека, чтобы извлечь его разум, или используй заполненный кристалл.");
      }
    });
  }
});
function lookedSoul(p) {
  try {
    const hit = p.getEntitiesFromViewDirection({ maxDistance: 12 }).map((h) => h.entity).find((x) => x.typeId === SOUL);
    return hit ? M.souls.get(hit.getDynamicProperty("fl3:id")) || null : null;
  } catch { return null; }
}

world.afterEvents.playerSpawn.subscribe((ev) => {
  if (!ev.initialSpawn) return;
  const p = ev.player;
  if (p.hasTag("fl3_kit")) return;
  try {
    const c = p.getComponent("minecraft:inventory").container;
    c.addItem(new ItemStack("fl:observer_crystal", 1));
    for (let i = 0; i < 3; i++) c.addItem(new ItemStack("fl:memory_shard", 1));
    p.addTag("fl3_kit");
    p.sendMessage("§bУ тебя Кристалл Наблюдателя и 3 Кристалла Памяти.§f Используй Кристалл Наблюдателя, чтобы создать мир душ.");
  } catch { }
});
