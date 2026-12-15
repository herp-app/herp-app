import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { APPS, CATEGORIES, STYLE, buildIconSvg, glyphPathsOf } from "./icons.mjs";

/**
 * @file Tests for the app icon generator: the tile (category colour, outline glyph in
 * white), the glyph read from a Material Symbols svg, and the app list that maps every app folder
 * in apps/herp-apps (read from the disk) to its own glyph and a category. Run with `node --test apps/herp-apps/_icons/icons.spec.mjs`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const GLYPH_SVG = '<svg xmlns="http://www.w3.org/2000/svg" height="48" viewBox="0 -960 960 960" width="48"><path d="M1 2h3"/><path d="M5 6h7"/></svg>';

describe("glyphPathsOf", () => {
    it("reads every path of a Material Symbols svg", () => {
        assert.deepEqual(glyphPathsOf(GLYPH_SVG), ["M1 2h3", "M5 6h7"]);
    });

    it("refuses an svg without a path", () => {
        assert.throws(() => glyphPathsOf("<svg></svg>"), /no path/);
    });
});

describe("buildIconSvg", () => {
    const svg = buildIconSvg({ color: "#2b7bb0", glyphPaths: ["M1 2h3"] });

    it("draws a rounded tile over the whole canvas in the category colour", () => {
        assert.match(svg, new RegExp(`viewBox="0 0 ${STYLE.canvas} ${STYLE.canvas}"`));
        assert.match(svg, new RegExp(`<rect width="${STYLE.canvas}" height="${STYLE.canvas}" rx="${STYLE.radius}" fill="#2b7bb0"/>`));
    });

    it("centres the glyph in white at the glyph scale, in the Material Symbols coordinates", () => {
        const size = Number((STYLE.canvas * STYLE.glyphScale).toFixed(2));
        const offset = Number(((STYLE.canvas - size) / 2).toFixed(2));
        assert.match(svg, new RegExp(`<svg x="${offset}" y="${offset}" width="${size}" height="${size}" viewBox="0 -960 960 960">`));
        assert.match(svg, /<path d="M1 2h3" fill="#fff"\/>/);
    });

    it("keeps to the icon contract of the core: small and without script", () => {
        assert.ok(Buffer.byteLength(svg) < 256 * 1024);
        assert.doesNotMatch(svg, /<script|\son\w+=|javascript:|foreignObject/i);
    });
});

describe("the app list", () => {
    it("names an existing category and app folder for every app", () => {
        for (const app of APPS) {
            assert.ok(CATEGORIES[app.category], `${app.dir}: unknown category ${app.category}`);
            assert.ok(existsSync(join(HERE, "..", app.dir, "manifest.yml")), `${app.dir}: no manifest.yml`);
        }
    });

    it("covers every app folder in apps/herp-apps, so a new app does not go without an icon", () => {
        const folders = readdirSync(join(HERE, ".."), { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_"))
            .map((entry) => entry.name)
            .sort();
        const dirs = APPS.map((app) => app.dir.split("/")[0]).sort();
        assert.deepEqual(dirs, folders);
    });

    it("gives every app its own glyph", () => {
        const glyphs = APPS.map((app) => app.glyph);
        assert.equal(new Set(glyphs).size, glyphs.length);
    });

    it("keeps the unfinished apps out of the marketplace", () => {
        const outside = APPS.filter((app) => !app.marketplace).map((app) => app.dir).sort();
        assert.deepEqual(outside, ["shipping", "website"]);
    });
});
