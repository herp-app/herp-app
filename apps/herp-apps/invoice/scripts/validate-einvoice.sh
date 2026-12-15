#!/usr/bin/env bash
# @file Dev tool, never a runtime dependency: validates the CII XML of the e-invoice fixtures with the
# official KoSIT validator plus the XRechnung validator configuration (which also holds the plain
# EN 16931 CII scenario) and with the Mustangproject CLI (Factur-X / ZUGFeRD rules). Java runs in Docker
# (eclipse-temurin JRE), so nothing is installed on the machine. Downloads go to .validators/, the
# fixture XMLs and the reports to .einvoice-out/ (both gitignored).
#
# Every fixture must be accepted with zero errors on the profile it targets; the negative-* documents
# must be refused (they prove the scenarios really ran). Exit code 0 when all expectations hold.
#
# Usage (from anywhere, pnpm and Docker in PATH):  apps/herp-apps/invoice/scripts/validate-einvoice.sh

set -euo pipefail

KOSIT_VERSION="1.6.3"
XRECHNUNG_CONFIG_TAG="v2026-08-31"
XRECHNUNG_CONFIG_ZIP="xrechnung-3.0.2-validator-configuration-2026-08-31.zip"
MUSTANG_VERSION="2.26.0"
JRE_IMAGE="eclipse-temurin:21-jre"

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
VALIDATORS="$APP_DIR/.validators"
OUT="$APP_DIR/.einvoice-out"
KOSIT_JAR="validator-$KOSIT_VERSION-standalone.jar"
MUSTANG_JAR="Mustang-CLI-$MUSTANG_VERSION.jar"
CONFIG_DIR="xrechnung-config-${XRECHNUNG_CONFIG_TAG#v}"

for tool in docker pnpm curl unzip; do
    command -v "$tool" >/dev/null 2>&1 || { echo "validate-einvoice: $tool is needed in PATH" >&2; exit 2; }
done

download() {
    local url="$1" target="$2"
    if [ ! -s "$VALIDATORS/$target" ]; then
        echo "downloading $target"
        curl -fsSL -o "$VALIDATORS/$target.part" "$url"
        mv "$VALIDATORS/$target.part" "$VALIDATORS/$target"
    fi
}

mkdir -p "$VALIDATORS"
download "https://github.com/itplr-kosit/validator/releases/download/v$KOSIT_VERSION/$KOSIT_JAR" "$KOSIT_JAR"
download "https://github.com/itplr-kosit/validator-configuration-xrechnung/releases/download/$XRECHNUNG_CONFIG_TAG/$XRECHNUNG_CONFIG_ZIP" "$XRECHNUNG_CONFIG_ZIP"
download "https://github.com/ZUGFeRD/mustangproject/releases/download/core-$MUSTANG_VERSION/$MUSTANG_JAR" "$MUSTANG_JAR"
if [ ! -f "$VALIDATORS/$CONFIG_DIR/scenarios.xml" ]; then
    rm -rf "$VALIDATORS/$CONFIG_DIR"
    unzip -q "$VALIDATORS/$XRECHNUNG_CONFIG_ZIP" -d "$VALIDATORS/$CONFIG_DIR"
fi

echo "writing fixture XMLs"
rm -rf "$OUT/kosit" "$OUT/mustang"
mkdir -p "$OUT/xml" "$OUT/kosit" "$OUT/mustang"
(cd "$APP_DIR" && pnpm exec tsx scripts/write-einvoice-fixtures.ts "$OUT/xml")

echo "running the KoSIT validator $KOSIT_VERSION (XRechnung configuration $XRECHNUNG_CONFIG_TAG)"
docker run --rm -v "$VALIDATORS":/validators:ro -v "$OUT":/out "$JRE_IMAGE" bash -c \
    "java -jar /validators/$KOSIT_JAR -s /validators/$CONFIG_DIR/scenarios.xml -r /validators/$CONFIG_DIR -o /out/kosit /out/xml/*.xml" \
    > "$OUT/kosit/kosit.log" 2>&1 || true

echo "running the Mustang CLI $MUSTANG_VERSION"
docker run --rm -v "$VALIDATORS":/validators:ro -v "$OUT":/out -w /tmp "$JRE_IMAGE" bash -c \
    "for file in /out/xml/*.xml; do name=\$(basename \"\$file\" .xml); java -jar /validators/$MUSTANG_JAR --action validate --source \"\$file\" --no-notices --disable-file-logging > /out/mustang/\$name.xml 2> /out/mustang/\$name.log || true; done"

count() {
    # count <pattern> <file>: number of matches, also within one long line
    { grep -o "$1" "$2" 2>/dev/null || true; } | wc -l | tr -d ' '
}

failures=0
printf "\n%-44s | %-34s | %-30s | %s\n" "fixture" "KoSIT" "Mustang" "expected"
printf -- "-%.0s" $(seq 1 130); echo
for file in "$OUT"/xml/*.xml; do
    name="$(basename "$file" .xml)"
    report="$OUT/kosit/$name-report.xml"
    if [ -f "$report" ]; then
        scenario="$(grep -o '<s:name>[^<]*</s:name>' "$report" | head -1 | sed -e 's/<[^>]*>//g')"
        if grep -q '<rep:accept' "$report"; then kosit="accept"; else kosit="reject"; fi
        kosit_errors="$(count '<rep:message[^>]*level="error"' "$report")"
        kosit_warnings="$(count '<rep:message[^>]*level="warning"' "$report")"
    else
        scenario="-"; kosit="no report"; kosit_errors="?"; kosit_warnings="?"
    fi
    mustang_report="$OUT/mustang/$name.xml"
    mustang="$(grep -o '<summary status="[a-z]*"' "$mustang_report" 2>/dev/null | tail -1 | sed -e 's/.*status="//' -e 's/"//')"
    mustang="${mustang:-no report}"
    mustang_errors="$(count '<error' "$mustang_report")"
    mustang_warnings="$(count '<warning' "$mustang_report")"

    if [[ "$name" == negative-* ]]; then
        expected="refused"
        [ "$kosit" = "reject" ] || failures=$((failures + 1))
    else
        expected="valid"
        if [ "$kosit" != "accept" ] || [ "$kosit_errors" != "0" ] || [ "$mustang" != "valid" ] || [ "$mustang_errors" != "0" ]; then
            failures=$((failures + 1))
            expected="valid  <-- FAILED"
        fi
    fi
    printf "%-44s | %-6s E%-2s W%-2s %-18.18s | %-9s E%-2s W%-2s            | %s\n" \
        "$name" "$kosit" "$kosit_errors" "$kosit_warnings" "$scenario" "$mustang" "$mustang_errors" "$mustang_warnings" "$expected"
done

echo
for file in "$OUT"/mustang/*.xml "$OUT"/kosit/*-report.xml; do
    messages="$(grep -o '<warning[^>]*>[^<]*\|<error[^>]*>[^<]*\|<rep:message[^>]*level="\(error\|warning\)"[^>]*>[^<]*' "$file" 2>/dev/null | sed -E 's/ xpathLocation="[^"]*"//; s/<(rep:message|warning|error)[^>]*>//' || true)"
    if [ -n "$messages" ]; then
        echo "$(basename "$file"):"
        echo "$messages" | sed 's/^/    /'
    fi
done

echo
if [ "$failures" -eq 0 ]; then
    echo "validate-einvoice: all fixtures as expected (reports in $OUT)"
else
    echo "validate-einvoice: $failures fixture(s) not as expected (reports in $OUT)" >&2
    exit 1
fi
