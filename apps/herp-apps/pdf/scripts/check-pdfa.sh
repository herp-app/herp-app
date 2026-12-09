#!/usr/bin/env bash
# @file Dev-only check of the PDF/A output: starts Gotenberg 8.37.0 in Docker, renders sample
# documents through the real createPdf node (scripts/check-pdfa.ts), and validates them with
# veraPDF (PDF/A-3b) and Mustangproject (ZUGFeRD / Factur-X, which runs veraPDF and the
# EN 16931 schematron). Nothing of it is a runtime dependency of the app.
#
# Needs Docker, pnpm and Node 24 on the PATH, and network access for the first run. The
# downloads (Mustang CLI jar, a FeRD EN 16931 sample invoice) go to .validators/, which git
# ignores, and are checked against their hashes. The rendered PDFs land in .validators/out/.
#
# Usage: scripts/check-pdfa.sh   (GOTENBERG_PORT=3997 by default)
# Exit code 0 only when every check passes.
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$APP_DIR/.validators"
OUT="$TOOLS/out"

GOTENBERG_IMAGE="gotenberg/gotenberg:8.37.0"
VERAPDF_IMAGE="verapdf/cli:v1.30.4"
JAVA_IMAGE="eclipse-temurin:21-jre"
MUSTANG_VERSION="2.26.0"
MUSTANG_JAR="Mustang-CLI-$MUSTANG_VERSION.jar"
MUSTANG_SHA1="8755fc333032f802ad7dcf3930201edfe64014e2"
# ZUGFeRD 2.5.2 sample E05 "Einfach" (profile EN 16931), as Mustangproject mirrors the FeRD set.
SAMPLE_COMMIT="6a00f117844ba1ac81b2d22921f677e96503a8f8"
SAMPLE_PATH="library/src/test/resources/ZF252_Beispiele/3.%20EN16931/E05_Einfach/E05_01_Einfach.xml"
SAMPLE_SHA256="239272bc8c226c8d7f6058fef48722a15a48808dc0536a702662fef24e809fc7"
PORT="${GOTENBERG_PORT:-3997}"
CONTAINER="herp-pdf-check-gotenberg"

fail() { echo "check-pdfa: $*" >&2; exit 1; }

command -v docker >/dev/null || fail "docker is not installed"
command -v pnpm >/dev/null || fail "pnpm is not on the PATH (Node 24)"
mkdir -p "$TOOLS" "$OUT"
rm -f "$OUT"/*.pdf

# Downloads once, then only when the hash does not match.
fetch() {
    local url="$1" file="$2" algorithm="$3" hash="$4"
    if [[ -f "$file" ]] && echo "$hash  $file" | shasum -a "$algorithm" -c - >/dev/null 2>&1; then
        return
    fi
    echo "check-pdfa: downloading $(basename "$file")"
    curl -sfL -o "$file" "$url" || fail "could not download $url"
    echo "$hash  $file" | shasum -a "$algorithm" -c - >/dev/null || fail "$(basename "$file") does not match its hash"
}
fetch "https://repo1.maven.org/maven2/org/mustangproject/Mustang-CLI/$MUSTANG_VERSION/$MUSTANG_JAR" "$TOOLS/$MUSTANG_JAR" 1 "$MUSTANG_SHA1"
fetch "https://raw.githubusercontent.com/ZUGFeRD/mustangproject/$SAMPLE_COMMIT/$SAMPLE_PATH" "$TOOLS/factur-x.xml" 256 "$SAMPLE_SHA256"

cleanup() { docker rm -f "$CONTAINER" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup
echo "check-pdfa: starting $GOTENBERG_IMAGE on port $PORT"
docker run -d --rm --name "$CONTAINER" -p "127.0.0.1:$PORT:3000" "$GOTENBERG_IMAGE" gotenberg --api-timeout=120s >/dev/null
for _ in $(seq 1 60); do
    curl -sf "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break
    sleep 1
done
curl -sf "http://127.0.0.1:$PORT/health" >/dev/null || fail "Gotenberg did not come up"

(cd "$APP_DIR" && pnpm exec tsx scripts/check-pdfa.ts --gotenberg "http://127.0.0.1:$PORT" --xml "$TOOLS/factur-x.xml" --out "$OUT")

status=0

for pdf in invoice-pdfa.pdf plain-pdfa.pdf; do
    report="$(docker run --rm -v "$OUT:/data:ro" "$VERAPDF_IMAGE" --flavour 3b --format xml "/data/$pdf" 2>/dev/null || true)"
    if grep -q 'isCompliant="true"' <<<"$report"; then
        echo "veraPDF  PDF/A-3b  $pdf: PASS"
    else
        echo "veraPDF  PDF/A-3b  $pdf: FAIL"
        grep -E '<rule |<description>' <<<"$report" | sed 's/^ */    /' || true
        status=1
    fi
done

report="$(docker run --rm -v "$TOOLS:/tools:ro" "$JAVA_IMAGE" \
    java -jar "/tools/$MUSTANG_JAR" --action validate --source /tools/out/invoice-pdfa.pdf --no-notices 2>/dev/null || true)"
# The last summary is the overall one (pdf and xml each have their own before it).
overall="$(grep -o '<summary status="[a-z]*"/>' <<<"$report" | tail -n 1)"
if [[ "$overall" == '<summary status="valid"/>' ]]; then
    echo "Mustang  ZUGFeRD   invoice-pdfa.pdf: PASS (pdf and xml valid)"
else
    echo "Mustang  ZUGFeRD   invoice-pdfa.pdf: FAIL"
    sed -n '/<validation/,/<\/validation>/p' <<<"$report" | sed 's/^/    /'
    status=1
fi

exit "$status"
