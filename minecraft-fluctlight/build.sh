#!/usr/bin/env bash
# Собирает аддон (dist/Fluctlight.mcaddon) и полный архив с документацией (dist/Fluctlight_full.zip)
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/Fluctlight.mcaddon dist/Fluctlight_full.zip
zip -qr dist/Fluctlight.mcaddon Fluctlight_BP Fluctlight_RP
STAGE=$(mktemp -d)
mkdir -p "$STAGE/Fluctlight/Документация" "$STAGE/Fluctlight/Исходники"
cp dist/Fluctlight.mcaddon "$STAGE/Fluctlight/"
cp docs/0_ПРОЧТИ_МЕНЯ.txt "$STAGE/Fluctlight/ПРОЧТИ_МЕНЯ.txt"
cp docs/[1-9]_*.md "$STAGE/Fluctlight/Документация/"
cp -r Fluctlight_BP Fluctlight_RP build.sh make_textures.py README.md "$STAGE/Fluctlight/Исходники/"
(cd "$STAGE" && zip -qr - Fluctlight) > dist/Fluctlight_full.zip
rm -r "$STAGE"
echo "Готово: dist/Fluctlight.mcaddon и dist/Fluctlight_full.zip"
