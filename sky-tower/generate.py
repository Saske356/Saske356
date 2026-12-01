"""Генерирует JSON-файлы и оригинальные текстуры аддона «Клинки Небесной Башни»."""
import json, os, random
from PIL import Image, ImageDraw

BP, RP = "SkyTower_BP", "SkyTower_RP"
U = {"bp": "97d2a6c5-ff57-4a03-a956-7924278d1012", "bpd": "c8e87797-a917-44a8-b918-2508e440a6e2",
     "bps": "909b6845-590b-4558-a0cb-fdb95a743b81", "rp": "d6cfb7c0-f8b4-4edc-b2a7-5aeb21395e4c",
     "rpr": "5d0f3c58-7c1e-4f8a-9b7e-2a6f1c9e0b11"}
VER = [1, 0, 0]


def w(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if isinstance(data, (dict, list)):
        data = json.dumps(data, ensure_ascii=False, indent=2)
    open(path, "w", encoding="utf-8").write(data)


# ---------------------------------------------------------------- манифесты
w(f"{BP}/manifest.json", {"format_version": 2, "header": {
    "name": "Клинки Небесной Башни (BP)", "description": "Мечи, мечевые навыки, уровни, мобы и башня с боссами.",
    "uuid": U["bp"], "version": VER, "min_engine_version": [1, 21, 90]},
    "modules": [{"type": "data", "uuid": U["bpd"], "version": VER},
                {"type": "script", "language": "javascript", "uuid": U["bps"], "version": VER, "entry": "scripts/main.js"}],
    "dependencies": [{"uuid": U["rp"], "version": VER}, {"module_name": "@minecraft/server", "version": "2.0.0"},
                     {"module_name": "@minecraft/server-ui", "version": "2.0.0"}]})
w(f"{RP}/manifest.json", {"format_version": 2, "header": {
    "name": "Клинки Небесной Башни (RP)", "description": "Модели и текстуры.", "uuid": U["rp"], "version": VER,
    "min_engine_version": [1, 21, 90]}, "modules": [{"type": "resources", "uuid": U["rpr"], "version": VER}],
    "dependencies": [{"uuid": U["bp"], "version": VER}]})

# ---------------------------------------------------------------- мечи и предметы
SWORDS = [  # id, ru, en, урон, прочность, цвета клинка
    ("bronze_blade", "Бронзовый клинок", "Bronze Blade", 6, 300, (205, 127, 50), (240, 170, 90)),
    ("steel_blade", "Стальной клинок", "Steel Blade", 8, 600, (170, 175, 185), (225, 230, 240)),
    ("moon_blade", "Лунный клинок", "Moon Blade", 10, 1000, (120, 140, 220), (200, 215, 255)),
    ("star_blade", "Звёздный клинок", "Star Blade", 13, 1600, (40, 30, 80), (250, 220, 120)),
    ("dawn_blade", "Клинок Зари", "Dawn Blade", 17, 3000, (240, 120, 60), (255, 240, 190)),
]
ITEMS = [  # id, ru, en, stack
    ("monster_core", "Ядро монстра", "Monster Core", 64),
    ("guardian_crystal", "Кристалл Стража", "Guardian Crystal", 16),
    ("tower_key", "Ключ Небесной Башни", "Sky Tower Key", 1),
]
lang_ru, lang_en = [], []
tex = {}
for sid, ru, en, dmg, dur, c1, c2 in SWORDS:
    w(f"{BP}/items/{sid}.json", {"format_version": "1.21.90", "minecraft:item": {
        "description": {"identifier": f"skt:{sid}", "menu_category": {"category": "equipment", "group": "minecraft:itemGroup.name.sword"}},
        "components": {
            "minecraft:icon": f"skt_{sid}", "minecraft:display_name": {"value": f"item.skt:{sid}.name"},
            "minecraft:max_stack_size": 1, "minecraft:hand_equipped": True, "minecraft:damage": {"value": dmg},
            "minecraft:durability": {"max_durability": dur}, "minecraft:enchantable": {"slot": "sword", "value": 14},
            "minecraft:tags": {"tags": ["minecraft:is_sword"]},
            "minecraft:glint": sid in ("star_blade", "dawn_blade"),
            "minecraft:repairable": {"repair_items": [{"items": ["minecraft:iron_ingot"], "repair_amount": dur // 4}]}}}})
    lang_ru.append(f"item.skt:{sid}.name={ru}"); lang_en.append(f"item.skt:{sid}.name={en}")
    tex[f"skt_{sid}"] = f"textures/items/{sid}"
for iid, ru, en, st in ITEMS:
    w(f"{BP}/items/{iid}.json", {"format_version": "1.21.90", "minecraft:item": {
        "description": {"identifier": f"skt:{iid}", "menu_category": {"category": "items"}},
        "components": {"minecraft:icon": f"skt_{iid}", "minecraft:display_name": {"value": f"item.skt:{iid}.name"},
                       "minecraft:max_stack_size": st, "minecraft:glint": iid != "monster_core"}}})
    lang_ru.append(f"item.skt:{iid}.name={ru}"); lang_en.append(f"item.skt:{iid}.name={en}")
    tex[f"skt_{iid}"] = f"textures/items/{iid}"
w(f"{RP}/textures/item_texture.json", {"resource_pack_name": "skytower", "texture_name": "atlas.items", "texture_data": {k: {"textures": v} for k, v in tex.items()}})

# ---------------------------------------------------------------- рецепты
def shaped(rid, pattern, key, result):
    w(f"{BP}/recipes/{rid}.json", {"format_version": "1.21.90", "minecraft:recipe_shaped": {
        "description": {"identifier": f"skt:{rid}"}, "tags": ["crafting_table"], "pattern": pattern,
        "key": {k: {"item": v} for k, v in key.items()}, "result": {"item": result}}})
def shapeless(rid, ings, result):
    w(f"{BP}/recipes/{rid}.json", {"format_version": "1.21.90", "minecraft:recipe_shapeless": {
        "description": {"identifier": f"skt:{rid}"}, "tags": ["crafting_table"],
        "ingredients": [{"item": i, "count": n} if n > 1 else {"item": i} for i, n in ings], "result": {"item": result}}})
shaped("bronze_blade", ["  C", " C ", "S  "], {"C": "minecraft:copper_ingot", "S": "minecraft:stick"}, "skt:bronze_blade")
shaped("steel_blade", ["  I", " I ", "S  "], {"I": "minecraft:iron_ingot", "S": "minecraft:stick"}, "skt:steel_blade")
shapeless("moon_blade", [("skt:steel_blade", 1), ("skt:monster_core", 3), ("minecraft:amethyst_shard", 2)], "skt:moon_blade")
shapeless("star_blade", [("skt:moon_blade", 1), ("skt:guardian_crystal", 1), ("minecraft:diamond", 2)], "skt:star_blade")
shapeless("tower_key", [("minecraft:compass", 1), ("skt:monster_core", 1), ("minecraft:gold_ingot", 1)], "skt:tower_key")

# ---------------------------------------------------------------- мобы
MOBS = {
    # id: ru, en, hp, dmg, speed, geo, scale, hostile, boss
    "boar": ("Клыкастый вепрь", "Tusk Boar", 16, 4, 0.27, "boar", 1.0, False, None),
    "goblin": ("Гоблин-рубака", "Goblin Hacker", 20, 4, 0.3, "humanoid", 0.75, True, None),
    "bone_knight": ("Костяной страж", "Bone Warden", 30, 6, 0.27, "humanoid", 1.0, True, None),
    "boar_king": ("Король Вепрей", "Boar King", 220, 9, 0.3, "boar", 2.4, True, "Этаж 1 · Король Вепрей"),
    "goblin_chief": ("Вождь Гоблинов", "Goblin Chieftain", 380, 12, 0.32, "humanoid", 1.7, True, "Этаж 2 · Вождь Гоблинов"),
    "bone_lord": ("Костяной Владыка", "Bone Sovereign", 600, 16, 0.3, "humanoid", 2.0, True, "Этаж 3 · Костяной Владыка"),
}
LOOT = {
    "boar": [("minecraft:porkchop", 1, 3, 1), ("skt:monster_core", 0, 1, 1)],
    "goblin": [("skt:monster_core", 1, 1, 1), ("minecraft:copper_ingot", 0, 2, 1)],
    "bone_knight": [("skt:monster_core", 1, 2, 1), ("minecraft:iron_ingot", 0, 2, 1), ("minecraft:bone", 1, 3, 1)],
    "boar_king": [("skt:monster_core", 6, 10, 1), ("skt:guardian_crystal", 1, 1, 1)],
    "goblin_chief": [("skt:monster_core", 8, 14, 1), ("skt:guardian_crystal", 1, 2, 1), ("minecraft:diamond", 1, 3, 1)],
    "bone_lord": [("skt:monster_core", 12, 20, 1), ("skt:guardian_crystal", 2, 3, 1), ("minecraft:diamond", 2, 5, 1)],
}
for mid, (ru, en, hp, dmg, spd, geo, scale, hostile, boss) in MOBS.items():
    comps = {
        "minecraft:type_family": {"family": ["skt_mob", "mob"] + (["monster"] if hostile else []) + (["skt_boss"] if boss else [])},
        "minecraft:health": {"value": hp, "max": hp}, "minecraft:attack": {"damage": dmg},
        "minecraft:movement": {"value": spd}, "minecraft:movement.basic": {}, "minecraft:jump.static": {},
        "minecraft:navigation.walk": {"can_path_over_water": True, "avoid_water": True},
        "minecraft:physics": {}, "minecraft:pushable": {"is_pushable": not boss, "is_pushable_by_piston": True},
        "minecraft:collision_box": {"width": 0.9 if geo == "boar" else 0.6, "height": 0.9 if geo == "boar" else 1.9},
        "minecraft:scale": {"value": scale}, "minecraft:breathable": {"total_supply": 15, "suffocate_time": 0},
        "minecraft:loot": {"table": f"loot_tables/entities/skt_{mid}.json"},
        "minecraft:nameable": {},
        "minecraft:behavior.float": {"priority": 0},
        "minecraft:behavior.melee_attack": {"priority": 2, "speed_multiplier": 1.25, "track_target": True},
        "minecraft:behavior.hurt_by_target": {"priority": 1},
        "minecraft:behavior.random_stroll": {"priority": 6, "speed_multiplier": 0.8},
        "minecraft:behavior.look_at_player": {"priority": 7, "look_distance": 8},
        "minecraft:behavior.random_look_around": {"priority": 8},
        "minecraft:experience_reward": {"on_death": "query.last_hit_by_player ? %d : 0" % (40 if boss else 3)},
    }
    if hostile:
        comps["minecraft:behavior.nearest_attackable_target"] = {"priority": 3, "must_see": True, "reselect_targets": True,
            "within_radius": 32 if boss else 16, "entity_types": [{"filters": {"test": "is_family", "subject": "other", "value": "player"}, "max_dist": 32 if boss else 16}]}
    if boss:
        comps["minecraft:boss"] = {"name": boss, "should_darken_sky": False, "hud_range": 40}
        comps["minecraft:knockback_resistance"] = {"value": 0.8}
        comps["minecraft:persistent"] = {}
        comps["minecraft:follow_range"] = {"value": 40, "max": 40}
        comps["minecraft:damage_sensor"] = {"triggers": [{"cause": "fall", "deals_damage": "no"}, {"cause": "suffocation", "deals_damage": "no"}]}
    else:
        comps["minecraft:despawn"] = {"despawn_from_distance": {}}
    w(f"{BP}/entities/{mid}.json", {"format_version": "1.21.90", "minecraft:entity": {
        "description": {"identifier": f"skt:{mid}", "is_spawnable": True, "is_summonable": True}, "components": comps}})
    pools = [{"rolls": 1, "entries": [{"type": "item", "name": it, "weight": 1, "functions": [{"function": "set_count", "count": {"min": a, "max": b}}]}]} for it, a, b, _ in LOOT[mid]]
    w(f"{BP}/loot_tables/entities/skt_{mid}.json", {"pools": pools})
    lang_ru.append(f"entity.skt:{mid}.name={ru}"); lang_en.append(f"entity.skt:{mid}.name={en}")
    lang_ru.append(f"item.spawn_egg.entity.skt:{mid}.name=Яйцо: {ru}"); lang_en.append(f"item.spawn_egg.entity.skt:{mid}.name=Spawn {en}")
    # клиент
    desc = {"identifier": f"skt:{mid}", "materials": {"default": "entity_alphatest"},
            "textures": {"default": f"textures/entity/skt_{mid}"}, "render_controllers": ["controller.render.default"],
            "spawn_egg": {"base_color": "#3b2a1a" if not hostile else "#202830", "overlay_color": "#d4a040" if boss else "#8a8f98"}}
    if geo == "boar":
        desc["geometry"] = {"default": "geometry.skt_boar"}
        desc["animations"] = {"walk": "animation.skt_boar.walk"}
        desc["scripts"] = {"animate": ["walk"]}
    else:
        desc["geometry"] = {"default": "geometry.humanoid.custom"}
        desc["animations"] = {"look_at_target": "animation.humanoid.look_at_target.default", "move": "animation.humanoid.move",
                              "attack": "animation.humanoid.attack.rotations"}
        desc["scripts"] = {"animate": ["look_at_target", "move", "attack"]}
    w(f"{RP}/entity/skt_{mid}.entity.json", {"format_version": "1.10.0", "minecraft:client_entity": {"description": desc}})

# естественное появление
def spawn_rule(mid, conds):
    w(f"{BP}/spawn_rules/{mid}.json", {"format_version": "1.8.0", "minecraft:spawn_rules": {
        "description": {"identifier": f"skt:{mid}", "population_control": "animal" if mid == "boar" else "monster"}, "conditions": [conds]}})
spawn_rule("boar", {"minecraft:spawns_on_surface": {}, "minecraft:brightness_filter": {"min": 7, "max": 15, "adjust_for_weather": False},
                    "minecraft:weight": {"default": 6}, "minecraft:herd": {"min_size": 1, "max_size": 3},
                    "minecraft:biome_filter": {"test": "has_biome_tag", "value": "animal"}})
spawn_rule("goblin", {"minecraft:spawns_on_surface": {}, "minecraft:brightness_filter": {"min": 0, "max": 7, "adjust_for_weather": True},
                      "minecraft:difficulty_filter": {"min": "easy", "max": "hard"}, "minecraft:weight": {"default": 20},
                      "minecraft:herd": {"min_size": 1, "max_size": 3}, "minecraft:biome_filter": {"test": "has_biome_tag", "value": "monster"}})
spawn_rule("bone_knight", {"minecraft:spawns_underground": {}, "minecraft:brightness_filter": {"min": 0, "max": 7, "adjust_for_weather": True},
                           "minecraft:difficulty_filter": {"min": "easy", "max": "hard"}, "minecraft:weight": {"default": 12},
                           "minecraft:biome_filter": {"test": "has_biome_tag", "value": "monster"}})

# модель и анимация вепря (оригинальная простая модель)
w(f"{RP}/models/entity/skt_boar.geo.json", {"format_version": "1.12.0", "minecraft:geometry": [{"description": {
    "identifier": "geometry.skt_boar", "texture_width": 64, "texture_height": 64, "visible_bounds_width": 3, "visible_bounds_height": 2.5, "visible_bounds_offset": [0, 0.8, 0]},
    "bones": [
        {"name": "body", "pivot": [0, 9, 0], "cubes": [{"origin": [-5, 6, -7], "size": [10, 8, 14], "uv": [0, 0]},
                                                       {"origin": [-2, 14, -5], "size": [4, 2, 10], "uv": [0, 44]}]},
        {"name": "head", "parent": "body", "pivot": [0, 11, -7], "cubes": [{"origin": [-3.5, 7, -13], "size": [7, 7, 6], "uv": [0, 22]},
            {"origin": [-2, 7, -15], "size": [4, 3, 2], "uv": [26, 22]},
            {"origin": [-3.5, 7, -14], "size": [1, 4, 1], "uv": [40, 22]}, {"origin": [2.5, 7, -14], "size": [1, 4, 1], "uv": [44, 22]}]},
        {"name": "leg0", "parent": "body", "pivot": [-3, 6, -4], "cubes": [{"origin": [-4.5, 0, -5.5], "size": [3, 6, 3], "uv": [0, 35]}]},
        {"name": "leg1", "parent": "body", "pivot": [3, 6, -4], "cubes": [{"origin": [1.5, 0, -5.5], "size": [3, 6, 3], "uv": [12, 35]}]},
        {"name": "leg2", "parent": "body", "pivot": [-3, 6, 5], "cubes": [{"origin": [-4.5, 0, 3.5], "size": [3, 6, 3], "uv": [24, 35]}]},
        {"name": "leg3", "parent": "body", "pivot": [3, 6, 5], "cubes": [{"origin": [1.5, 0, 3.5], "size": [3, 6, 3], "uv": [36, 35]}]}]}]})
leg = lambda sign: {"rotation": [f"{sign}math.cos(query.modified_distance_moved * 38.17) * 40 * query.modified_move_speed", 0, 0]}
w(f"{RP}/animations/skt_boar.animation.json", {"format_version": "1.8.0", "animations": {"animation.skt_boar.walk": {
    "loop": True, "bones": {"leg0": leg(""), "leg3": leg(""), "leg1": leg("-"), "leg2": leg("-")}}}})

# языки
for pack in (BP, RP):
    w(f"{pack}/texts/languages.json", ["ru_RU", "en_US"])
    w(f"{pack}/texts/ru_RU.lang", "\n".join(lang_ru) + "\npack.name=Клинки Небесной Башни\n")
    w(f"{pack}/texts/en_US.lang", "\n".join(lang_en) + "\npack.name=Sky Tower Blades\n")

# ---------------------------------------------------------------- текстуры
random.seed(5)
def noisy(c, a=10): return tuple(max(0, min(255, v + random.randint(-a, a))) for v in c) + (255,)
def fill(img, box, col, a=8):
    x0, y0, x1, y1 = box
    for x in range(x0, x1):
        for y in range(y0, y1): img.putpixel((x, y), noisy(col, a))
os.makedirs(f"{RP}/textures/items", exist_ok=True); os.makedirs(f"{RP}/textures/entity", exist_ok=True)

for sid, ru, en, dmg, dur, c1, c2 in SWORDS:
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    for i in range(3, 15):  # клинок по диагонали
        x, y = i, 15 - i
        im.putpixel((x, y), c2 + (255,))
        if x - 1 >= 0: im.putpixel((x - 1, y), c1 + (255,))
        if y + 1 < 16 and i > 3: im.putpixel((x, y + 1), tuple(int(v * 0.7) for v in c1) + (255,))
    im.putpixel((14, 1), (255, 255, 255, 255))
    for (x, y) in [(2, 11), (3, 12), (4, 13), (1, 10), (5, 14)]: im.putpixel((x, y), (90, 70, 50, 255))   # гарда
    for (x, y) in [(1, 14), (2, 13), (0, 15)]: im.putpixel((x, y), (60, 40, 30, 255))                    # рукоять
    im.putpixel((0, 15), c1 + (255,))
    im.save(f"{RP}/textures/items/{sid}.png")

def orb(path, col, hi):
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.ellipse([3, 3, 12, 12], fill=col + (255,), outline=tuple(int(v * 0.5) for v in col) + (255,))
    d.ellipse([5, 5, 8, 8], fill=hi + (255,)); im.save(path)
orb(f"{RP}/textures/items/monster_core.png", (150, 40, 60), (240, 120, 140))
im = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.polygon([(8, 0), (13, 7), (8, 15), (3, 7)], fill=(80, 220, 200, 255), outline=(20, 110, 100, 255))
d.polygon([(8, 3), (10, 7), (8, 12), (6, 7)], fill=(210, 255, 250, 255)); im.save(f"{RP}/textures/items/guardian_crystal.png")
im = Image.new("RGBA", (16, 16), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.ellipse([1, 1, 7, 7], outline=(230, 190, 60, 255), width=2); d.line([(6, 6), (14, 14)], fill=(230, 190, 60, 255), width=2)
d.line([(11, 13), (13, 11)], fill=(230, 190, 60, 255)); d.point((4, 4), fill=(120, 220, 255, 255)); im.save(f"{RP}/textures/items/tower_key.png")

def boar_tex(path, base, tusk):
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    fill(im, (0, 0, 64, 56), base, 14); fill(im, (0, 44, 28, 56), tuple(int(v * 0.6) for v in base), 8)
    fill(im, (26, 22, 40, 27), (210, 160, 150), 6); fill(im, (40, 22, 48, 28), tusk, 4)
    for x, y in [(6, 28), (13, 28)]: im.putpixel((x, y), (255, 60, 30, 255))
    im.save(path)
boar_tex(f"{RP}/textures/entity/skt_boar.png", (110, 75, 45), (235, 230, 210))
boar_tex(f"{RP}/textures/entity/skt_boar_king.png", (90, 60, 30), (255, 210, 60))

def human_tex(path, skin, armor, eyes, trim):
    im = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    fill(im, (0, 0, 32, 16), skin, 10)
    for x, y in [(9, 12), (10, 12), (13, 12), (14, 12)]: im.putpixel((x, y), eyes + (255,))
    for box in [(16, 16, 40, 32), (40, 16, 56, 32), (0, 16, 16, 32), (16, 48, 32, 64), (32, 48, 48, 64)]: fill(im, box, armor, 12)
    fill(im, (20, 20, 28, 22), trim, 4); fill(im, (8, 0, 16, 8), tuple(int(v * 0.8) for v in skin), 6)
    im.save(path)
human_tex(f"{RP}/textures/entity/skt_goblin.png", (95, 140, 60), (110, 80, 50), (255, 210, 40), (60, 40, 20))
human_tex(f"{RP}/textures/entity/skt_goblin_chief.png", (120, 150, 60), (150, 30, 30), (255, 240, 80), (230, 190, 60))
human_tex(f"{RP}/textures/entity/skt_bone_knight.png", (225, 220, 200), (70, 75, 85), (120, 200, 255), (150, 150, 160))
human_tex(f"{RP}/textures/entity/skt_bone_lord.png", (230, 225, 210), (55, 25, 80), (220, 80, 255), (230, 190, 60))

pi = Image.new("RGBA", (128, 128), (20, 30, 60, 255)); d = ImageDraw.Draw(pi)
d.rectangle([48, 20, 80, 120], fill=(200, 205, 220, 255)); d.polygon([(44, 20), (64, 2), (84, 20)], fill=(120, 180, 255, 255))
for y in range(30, 120, 22): d.rectangle([58, y, 70, y + 8], fill=(255, 220, 120, 255))
d.line([(20, 110), (100, 30)], fill=(255, 240, 190, 255), width=4)
pi.save(f"{BP}/pack_icon.png"); pi.save(f"{RP}/pack_icon.png")
print("ok")
