#!/usr/bin/env bash
# Собирает аддон (dist/Fluctlight.mcaddon) и полный архив с документацией (dist/Fluctlight_full.zip)
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/Fluctlight.mcaddon dist/Fluctlight_full.zip
# свои скины из папки skins/ — в слоты аддона
for f in skins/founder_*.png; do [ -f "$f" ] && cp "$f" Fluctlight_RP/textures/entity/souls/; done
zip -qr dist/Fluctlight.mcaddon Fluctlight_BP Fluctlight_RP
STAGE=$(mktemp -d)
mkdir -p "$STAGE/Fluctlight/Документация" "$STAGE/Fluctlight/Исходники"
cp dist/Fluctlight.mcaddon "$STAGE/Fluctlight/"
cp docs/0_ПРОЧТИ_МЕНЯ.txt "$STAGE/Fluctlight/ПРОЧТИ_МЕНЯ.txt"
cp docs/[1-9]_*.md "$STAGE/Fluctlight/Документация/"
cp -r Fluctlight_BP Fluctlight_RP build.sh make_textures.py README.md skins "$STAGE/Fluctlight/Исходники/"
mkdir -p "$STAGE/Fluctlight/Разум_жены_ИИ" && cp bridge/bridge.js bridge/package.json bridge/config.example.json bridge/wife_prompt.txt "$STAGE/Fluctlight/Разум_жены_ИИ/"
(cd "$STAGE" && zip -qr - Fluctlight) > dist/Fluctlight_full.zip
rm -r "$STAGE"
echo "Готово: dist/Fluctlight.mcaddon и dist/Fluctlight_full.zip"
