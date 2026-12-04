#!/bin/sh
# @file Writes the icon.svg of every marketplace app with icons.mjs, then renders out/preview.html
# to out/preview.png with headless Chrome (all icons on the light and the dark herp surface, at
# 128, 64, 40 and 28 px). Usage: ./render.sh
set -e
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node icons.mjs
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
    --window-size=1400,1200 --virtual-time-budget=2000 --allow-file-access-from-files \
    --screenshot="$PWD/out/preview.png" "file://$PWD/out/preview.html" >/dev/null 2>&1
echo "out/preview.png"
