"""Рисует оригинальные текстуры аддона: скин души, иконку кристалла и иконки паков."""
from PIL import Image, ImageDraw
import random, sys, os

out = sys.argv[1] if len(sys.argv) > 1 else "."
random.seed(7)

def noisy(c, a=10):
    return tuple(max(0, min(255, v + random.randint(-a, a))) for v in c) + (255,)

def fill(img, box, col, a=8):
    x0, y0, x1, y1 = box
    for x in range(x0, x1):
        for y in range(y0, y1):
            img.putpixel((x, y), noisy(col, a))

# ---- Скин души 64x64 (раскладка humanoid.custom) ----
skin = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
GLOW = (170, 235, 255)   # светящаяся кожа
HAIR = (235, 245, 255)   # серебристые волосы
ROBE = (245, 248, 255)   # белая мантия
TRIM = (70, 140, 255)    # синяя кайма
fill(skin, (0, 0, 32, 16), GLOW)              # голова
fill(skin, (8, 0, 16, 8), HAIR)                # макушка
fill(skin, (0, 8, 32, 10), HAIR)               # чёлка по кругу
fill(skin, (24, 8, 32, 16), HAIR)              # затылок
for x, y in [(9, 12), (10, 12), (13, 12), (14, 12)]:
    skin.putpixel((x, y), (40, 120, 255, 255))  # глаза
for x, y in [(9, 11), (14, 11)]:
    skin.putpixel((x, y), (255, 255, 255, 255))  # блики
skin.putpixel((11, 14), (120, 190, 230, 255)); skin.putpixel((12, 14), (120, 190, 230, 255))
fill(skin, (16, 16, 40, 32), ROBE)             # тело
fill(skin, (20, 20, 28, 21), TRIM, 4)          # пояс
fill(skin, (23, 21, 25, 32), TRIM, 4)          # кайма по центру
fill(skin, (40, 16, 56, 32), ROBE)             # правая рука
fill(skin, (44, 29, 48, 32), GLOW)             # ладонь
fill(skin, (0, 16, 16, 32), ROBE)              # правая нога
fill(skin, (4, 30, 8, 32), TRIM, 4)
fill(skin, (32, 48, 48, 64), ROBE)             # левая рука
fill(skin, (36, 61, 40, 64), GLOW)
fill(skin, (16, 48, 32, 64), ROBE)             # левая нога
fill(skin, (20, 62, 24, 64), TRIM, 4)
skin.save(os.path.join(out, "Fluctlight_RP/textures/entity/fluctlight.png"))

# ---- Иконка кристалла 16x16 ----
ic = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
d = ImageDraw.Draw(ic)
d.polygon([(8, 1), (13, 6), (8, 15), (3, 6)], fill=(90, 170, 255, 255), outline=(30, 70, 200, 255))
d.polygon([(8, 1), (10, 6), (8, 13), (6, 6)], fill=(190, 235, 255, 255))
ic.putpixel((7, 4), (255, 255, 255, 255)); ic.putpixel((8, 3), (255, 255, 255, 255))
ic.save(os.path.join(out, "Fluctlight_RP/textures/items/observer_crystal.png"))

# ---- Иконки паков 128x128: светящаяся сфера-душа ----
pi = Image.new("RGBA", (128, 128), (12, 20, 48, 255))
d = ImageDraw.Draw(pi)
for r in range(56, 0, -2):
    t = 1 - r / 56
    c = (int(40 + 200 * t), int(90 + 160 * t), int(200 + 55 * t), 255)
    d.ellipse([64 - r, 64 - r, 64 + r, 64 + r], fill=c)
for _ in range(40):
    x, y = random.randint(4, 123), random.randint(4, 123)
    d.point((x, y), fill=(220, 240, 255, 255))
pi.save(os.path.join(out, "Fluctlight_BP/pack_icon.png"))
pi.save(os.path.join(out, "Fluctlight_RP/pack_icon.png"))
print("ok")

# ---- Зверь (кабан) 64x64 ----
random.seed(11)
bt = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
fill(bt, (0, 0, 64, 40), (120, 82, 52), 14)
fill(bt, (0, 19, 28, 32), (105, 70, 44), 12)
fill(bt, (22, 19, 32, 24), (200, 160, 140), 8)   # пятачок
for x, y in [(6, 25), (13, 25)]: bt.putpixel((x, y), (20, 15, 10, 255))
bt.save(os.path.join(out, "Fluctlight_RP/textures/entity/fl_beast.png"))

# ---- Тень 64x64 (раскладка humanoid) ----
sh = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
DARK = (28, 18, 40)
for box in [(0, 0, 32, 16), (16, 16, 40, 32), (40, 16, 56, 32), (0, 16, 16, 32), (16, 48, 32, 64), (32, 48, 48, 64)]:
    fill(sh, box, DARK, 10)
for x, y in [(9, 12), (10, 12), (13, 12), (14, 12)]:
    sh.putpixel((x, y), (200, 40, 255, 255))
sh.save(os.path.join(out, "Fluctlight_RP/textures/entity/fl_shade.png"))

# ---- Кристалл Памяти 16x16 ----
ms = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
d = ImageDraw.Draw(ms)
d.polygon([(8, 1), (12, 8), (8, 15), (4, 8)], fill=(200, 110, 255, 255), outline=(110, 40, 180, 255))
d.polygon([(8, 3), (10, 8), (8, 12), (6, 8)], fill=(245, 215, 255, 255))
ms.save(os.path.join(out, "Fluctlight_RP/textures/items/memory_shard.png"))
print("ok2")
