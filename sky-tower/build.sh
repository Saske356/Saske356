#!/usr/bin/env bash
# Собирает dist/SkyTower.mcaddon и полный архив dist/SkyTower_full.zip с документацией
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/SkyTower.mcaddon dist/SkyTower_full.zip
zip -qr dist/SkyTower.mcaddon SkyTower_BP SkyTower_RP
STAGE=$(mktemp -d)
mkdir -p "$STAGE/SkyTower/Документация" "$STAGE/SkyTower/Исходники"
cp dist/SkyTower.mcaddon "$STAGE/SkyTower/"
cp docs/0_ПРОЧТИ_МЕНЯ.txt "$STAGE/SkyTower/ПРОЧТИ_МЕНЯ.txt"
cp docs/[1-9]_*.md "$STAGE/SkyTower/Документация/"
cp -r SkyTower_BP SkyTower_RP build.sh generate.py "$STAGE/SkyTower/Исходники/"
(cd "$STAGE" && zip -qr - SkyTower) > dist/SkyTower_full.zip
rm -r "$STAGE"
echo "Готово: dist/SkyTower.mcaddon и dist/SkyTower_full.zip"
