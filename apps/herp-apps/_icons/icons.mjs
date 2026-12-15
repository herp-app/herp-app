import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * @file Generates the icon.svg of every app in apps/herp-apps in one style: a rounded
 * tile in the colour of the app's category with a white outline glyph from Material Symbols
 * Rounded. The glyphs are kept as svg files in glyphs/ and fetched once when one is missing.
 * Also writes out/preview.html with all icons on the light and the dark herp surface.
 * Usage: node apps/herp-apps/_icons/icons.mjs (or ./render.sh for the preview png as well).
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const APPS_ROOT = join(HERE, "..");
const GLYPH_DIR = join(HERE, "glyphs");
const OUT_DIR = join(HERE, "out");

/** The style tokens. Change them here and run the script again. */
export const STYLE = {
    /** The svg canvas; the tile fills it. */
    canvas: 64,
    /** Corner radius of the tile, 23 % of the canvas. */
    radius: 14.7,
    /** Glyph size as part of the canvas. */
    glyphScale: 0.58,
    /** A light from above over the tile colour: white at this opacity, fading out at gradientEnd. */
    gradientOpacity: 0.16,
    gradientEnd: 0.55,
    /** A hairline edge so a light tile still has a border on a light page. */
    edgeOpacity: 0.06,
    /** Material Symbols Rounded, outline (no fill), this weight. */
    glyphWeight: 500,
};

/** One colour per category. The tile takes it, the glyph is white. */
export const CATEGORIES = {
    data: { label: "Data", color: "#2b7bb0" },
    communication: { label: "Communication", color: "#d6431f" },
    integration: { label: "Integration", color: "#1f7a6c" },
    ai: { label: "AI", color: "#6a4fcf" },
    documents: { label: "Documents", color: "#b06e0c" },
    operations: { label: "Operations", color: "#575756" },
};

/**
 * Every app: its folder (where manifest.yml lies), its Material Symbols glyph, its category and
 * whether it goes into the marketplace. Shipping and website get an icon but are not finished yet.
 */
export const APPS = [
    { dir: "masterdata", glyph: "inventory_2", category: "data", marketplace: true },
    { dir: "ordermanagement", glyph: "receipt_long", category: "data", marketplace: true },
    { dir: "shipping", glyph: "local_shipping", category: "data", marketplace: false },
    { dir: "email", glyph: "mail", category: "communication", marketplace: true },
    { dir: "website", glyph: "language", category: "communication", marketplace: false },
    { dir: "gateway", glyph: "api", category: "integration", marketplace: true },
    { dir: "integrator", glyph: "sync_alt", category: "integration", marketplace: true },
    { dir: "mcp", glyph: "hub", category: "integration", marketplace: true },
    { dir: "mcp-admin", glyph: "build", category: "integration", marketplace: true },
    { dir: "ai", glyph: "auto_awesome", category: "ai", marketplace: true },
    { dir: "pdf", glyph: "picture_as_pdf", category: "documents", marketplace: true },
    { dir: "invoice", glyph: "euro", category: "documents", marketplace: true },
    { dir: "webdav", glyph: "folder_shared", category: "documents", marketplace: true },
    { dir: "backup/server", glyph: "backup", category: "operations", marketplace: true },
];

function round(value) {
    return Number(value.toFixed(2));
}

/** The `d` of every path in a Material Symbols svg. */
export function glyphPathsOf(svgText) {
    const paths = [...svgText.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((match) => match[1]);
    if (paths.length === 0) {
        throw new Error("The glyph svg has no path");
    }
    return paths;
}

/** The icon svg: the tile in `color`, the light, the edge and the glyph in white. */
export function buildIconSvg({ color, glyphPaths }) {
    const { canvas, radius } = STYLE;
    const size = round(canvas * STYLE.glyphScale);
    const offset = round((canvas - size) / 2);
    const glyph = glyphPaths.map((d) => `<path d="${d}" fill="#fff"/>`).join("");
    return [
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${canvas} ${canvas}" width="${canvas}" height="${canvas}">`,
        `<defs><linearGradient id="light" x1="0" y1="0" x2="0" y2="1">`,
        `<stop offset="0" stop-color="#fff" stop-opacity="${STYLE.gradientOpacity}"/>`,
        `<stop offset="${STYLE.gradientEnd}" stop-color="#fff" stop-opacity="0"/>`,
        `</linearGradient></defs>`,
        `<rect width="${canvas}" height="${canvas}" rx="${radius}" fill="${color}"/>`,
        `<rect width="${canvas}" height="${canvas}" rx="${radius}" fill="url(#light)"/>`,
        `<rect x="0.5" y="0.5" width="${canvas - 1}" height="${canvas - 1}" rx="${round(radius - 0.5)}" fill="none" stroke="#000" stroke-opacity="${STYLE.edgeOpacity}"/>`,
        `<svg x="${offset}" y="${offset}" width="${size}" height="${size}" viewBox="0 -960 960 960">${glyph}</svg>`,
        `</svg>`,
        "",
    ].join("\n");
}

function glyphUrl(name) {
    return `https://fonts.gstatic.com/s/i/short-term/release/materialsymbolsrounded/${name}/wght${STYLE.glyphWeight}/48px.svg`;
}

/** The glyph svg from glyphs/, fetched from Google Fonts the first time. */
async function loadGlyph(name) {
    const file = join(GLYPH_DIR, `${name}-wght${STYLE.glyphWeight}.svg`);
    if (!existsSync(file)) {
        const response = await fetch(glyphUrl(name));
        if (!response.ok) {
            throw new Error(`Glyph "${name}" could not be fetched: HTTP ${response.status}`);
        }
        mkdirSync(GLYPH_DIR, { recursive: true });
        writeFileSync(file, await response.text());
        console.log(`fetched glyphs/${name}-wght${STYLE.glyphWeight}.svg`);
    }
    return readFileSync(file, "utf8");
}

function previewHtml(icons) {
    const cells = (size) => icons
        .map(({ dir, path }) => `<figure><img src="${path}" width="${size}" height="${size}" alt=""><figcaption>${dir}</figcaption></figure>`)
        .join("");
    const panel = (theme) => `<section class="${theme}">${[128, 64, 40, 28].map((size) => `<div class="row">${cells(size)}</div>`).join("")}</section>`;
    return `<!doctype html>
<!-- @file Preview of all app icons, written by icons.mjs. Open it or run render.sh for a png. -->
<html><head><meta charset="utf-8"><style>
body { margin: 0; font: 12px -apple-system, Helvetica, Arial, sans-serif; display: grid; }
section { padding: 32px; display: grid; gap: 28px; }
.light { background: #ffffff; color: #6b6b66; }
.dark { background: #1c1b22; color: #a3a3ab; }
.row { display: flex; flex-wrap: wrap; gap: 20px; align-items: end; }
figure { margin: 0; display: grid; justify-items: center; gap: 6px; }
.row:not(:first-child) figcaption { display: none; }
</style></head><body>${panel("light")}${panel("dark")}</body></html>
`;
}

async function main() {
    const icons = [];
    for (const app of APPS) {
        const glyphPaths = glyphPathsOf(await loadGlyph(app.glyph));
        const svg = buildIconSvg({ color: CATEGORIES[app.category].color, glyphPaths });
        const file = join(APPS_ROOT, app.dir, "icon.svg");
        writeFileSync(file, svg);
        console.log(`wrote ${app.dir}/icon.svg`);
        icons.push({ dir: app.dir, path: relative(OUT_DIR, file) });
    }
    mkdirSync(OUT_DIR, { recursive: true });
    writeFileSync(join(OUT_DIR, "preview.html"), previewHtml(icons));
    console.log("wrote out/preview.html");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    await main();
}
