#!/bin/sh
# @file Renders the App Store screenshots (1320x2868, the 6.9" size) from frame.html and the real
# app screenshots in ../ with headless Chrome, in English and German, then scales them to the 6.3"
# size (1206x2622). Also renders the header / search banners from banner.html.
# Usage: ./render.sh (writes out/<lang>/6.9/, out/<lang>/6.3/ and out/banner/).
set -e
cd "$(dirname "$0")"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

enc() { python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$1"; }

render() { # lang out-name shot theme eyebrow title sub
    mkdir -p "out/$1/6.9"
    url="file://$PWD/frame.html?shot=$(enc "../$3")&theme=$4&eyebrow=$(enc "$5")&title=$(enc "$6")&sub=$(enc "$7")"
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
        --window-size=1320,2868 --virtual-time-budget=3000 --allow-file-access-from-files \
        --screenshot="$PWD/out/$1/6.9/$2.png" "$url" >/dev/null 2>&1
    echo "out/$1/6.9/$2.png"
}

render en 01-home   IMG_8607.PNG light "herp on your iPhone"  "Your workflows,|*one tap* away."      "Start the workflows of your herp right from the home screen."
render en 02-scan   IMG_8615.PNG dark  "Document scanner"     "Scan paper into|*clean PDFs.*"         "Edges found, perspective fixed, ready to file."
render en 03-filed  IMG_8616.PNG light "Filed automatically"  "Every scan lands|*where it belongs.*"   "The workflow stores the PDF in the right record and shows it right away."
render en 04-form   IMG_8611.PNG light "Forms"                "Fill in tasks|*on the go.*"            "The forms of your herp, made for one hand."
render en 05-photos IMG_8613.PNG light "Photo documentation"  "Photos straight|*into your records.*"   "Take photos or pick them from your library. herp stores them for you."
render en 06-tasks  IMG_8612.PNG dark  "Open tasks"           "Nothing|*slips through.*"              "Tasks that wait for you show up first, ready to pick up."

render de 01-home   IMG_8607.PNG light "herp auf deinem iPhone" "Deine Workflows,|*einen Tipp* entfernt." "Starte die Workflows deines herp direkt vom Startbildschirm."
render de 02-scan   IMG_8615.PNG dark  "Dokumentenscanner"      "Papier scannen,|*als sauberes PDF.*"     "Kanten erkannt, Perspektive korrigiert, bereit zum Ablegen."
render de 03-filed  IMG_8616.PNG light "Automatisch abgelegt"   "Jeder Scan landet|*am richtigen Ort.*"   "Der Workflow legt das PDF im passenden Datensatz ab und zeigt es sofort."
render de 04-form   IMG_8611.PNG light "Formulare"              "Aufgaben erledigen,|*auch unterwegs.*"   "Die Formulare deines herp, gemacht für eine Hand."
render de 05-photos IMG_8613.PNG light "Fotodokumentation"      "Fotos direkt|*in deine Datensätze.*"     "Mach Fotos oder wähle sie aus der Mediathek. herp legt sie für dich ab."
render de 06-tasks  IMG_8612.PNG dark  "Offene Aufgaben"        "Nichts geht|*verloren.*"                 "Aufgaben, die auf dich warten, stehen ganz oben, bereit zum Weitermachen."

# The 6.3" size (1206x2622) for App Store Connect's 6.1"/6.3" slot, scaled from the 6.9" pictures.
for lang in en de; do
    mkdir -p "out/$lang/6.3"
    for file in "out/$lang/6.9/"0*.png; do
        sips -z 2622 1206 "$file" --out "out/$lang/6.3/$(basename "$file")" >/dev/null
    done
    echo "out/$lang/6.3/ (1206x2622)"
done

# Header / search banners (5244x2950 and 3840x1646), English and German. Rendered at half size with
# a device scale factor of 2, so text and frames stay sharp.
mkdir -p out/banner
banner() { # out-name css-width css-height eyebrow title sub
    url="file://$PWD/banner.html?eyebrow=$(enc "$4")&title=$(enc "$5")&sub=$(enc "$6")"
    "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 \
        --window-size="$2,$3" --virtual-time-budget=3000 --allow-file-access-from-files \
        --screenshot="$PWD/out/banner/$1.png" "$url" >/dev/null 2>&1
    echo "out/banner/$1.png"
}
for size in "5244x2950 2622 1475" "3840x1646 1920 823"; do
    set -- $size
    banner "en-$1" "$2" "$3" "herp on your iPhone" "Your workflows,|*one tap* away." "Start them with a tap or a QR code, answer with a form, a photo or a scan."
    banner "de-$1" "$2" "$3" "herp auf deinem iPhone" "Deine Workflows,|*einen Tipp* entfernt." "Starte sie mit einem Tipp oder per QR-Code, antworte mit Formular, Foto oder Scan."
done
