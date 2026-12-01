#!/usr/bin/env bash
# Собирает аддон в один файл Fluctlight.mcaddon (открывается в Minecraft двойным нажатием)
set -e
cd "$(dirname "$0")"
mkdir -p dist
rm -f dist/Fluctlight.mcaddon
zip -qr dist/Fluctlight.mcaddon Fluctlight_BP Fluctlight_RP
echo "Готово: dist/Fluctlight.mcaddon"
