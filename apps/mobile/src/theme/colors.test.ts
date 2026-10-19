import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    CARD_COLOR_FALLBACK,
    CARD_PALETTE,
    TEXT_ON_DARK,
    TEXT_ON_LIGHT,
    cardColors,
    normalizeHex,
    relativeLuminance,
    resolveCardColor,
    textColorOn,
} from "./colors";
import { CARD_ICON_FALLBACK, resolveMaterialIcon, toVectorIconName } from "./icons";

/**
 * @file Tests for card colours (palette keys, hex normalisation, fallback, WCAG luminance and text
 * colour, cardColors) and card icons (ligature-to-dash conversion, glyph-map check, fallback).
 */

describe("resolveCardColor", () => {
    it("maps the 19 MUI hues plus primary and secondary", () => {
        assert.equal(Object.keys(CARD_PALETTE).length, 21);
        assert.equal(resolveCardColor("primary"), "#73BBDC");
        assert.equal(resolveCardColor("secondary"), "#328DC5");
        assert.equal(resolveCardColor("red"), "#F44336");
        assert.equal(resolveCardColor("deepPurple"), "#673AB7");
        assert.equal(resolveCardColor("blueGrey"), "#607D8B");
        assert.equal(resolveCardColor(" teal "), "#009688");
    });

    it("passes hex values through, normalised", () => {
        assert.equal(resolveCardColor("#abc"), "#AABBCC");
        assert.equal(resolveCardColor("#a1b2c3"), "#A1B2C3");
        assert.equal(resolveCardColor("#a1b2c3ff"), "#A1B2C3");
        assert.equal(resolveCardColor("#abcd"), "#AABBCC");
    });

    it("falls back to grey for empty, unknown and malformed values", () => {
        for (const value of [undefined, null, "", "  ", "magenta", "#12", "#ggg", "rgb(1,2,3)", "toString", "__proto__", "constructor"]) {
            assert.equal(resolveCardColor(value), CARD_COLOR_FALLBACK, String(value));
        }
    });
});

describe("normalizeHex", () => {
    it("rejects non-hex strings", () => {
        assert.equal(normalizeHex("abc"), undefined);
        assert.equal(normalizeHex("#12345"), undefined);
    });
});

describe("text colour by luminance", () => {
    it("computes WCAG luminance", () => {
        assert.equal(relativeLuminance("#000000"), 0);
        assert.equal(relativeLuminance("#FFFFFF"), 1);
        assert.equal(relativeLuminance("nope"), undefined);
    });

    it("puts black on light and white on dark backgrounds", () => {
        assert.equal(textColorOn("#FFFFFF"), TEXT_ON_LIGHT);
        assert.equal(textColorOn("#000000"), TEXT_ON_DARK);
        assert.equal(textColorOn(CARD_PALETTE.yellow!), TEXT_ON_LIGHT);
        assert.equal(textColorOn(CARD_PALETTE.lime!), TEXT_ON_LIGHT);
        assert.equal(textColorOn(CARD_PALETTE.primary!), TEXT_ON_LIGHT);
        assert.equal(textColorOn(CARD_PALETTE.indigo!), TEXT_ON_DARK);
        assert.equal(textColorOn(CARD_PALETTE.brown!), TEXT_ON_DARK);
        assert.equal(textColorOn(CARD_PALETTE.deepPurple!), TEXT_ON_DARK);
        assert.equal(textColorOn(CARD_COLOR_FALLBACK), TEXT_ON_LIGHT);
    });

    it("picks the colour with the higher contrast", () => {
        const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        for (const hex of Object.values(CARD_PALETTE)) {
            const luminance = relativeLuminance(hex)!;
            const text = textColorOn(hex);
            const chosen = contrast(luminance, text === TEXT_ON_LIGHT ? 0 : 1);
            const other = contrast(luminance, text === TEXT_ON_LIGHT ? 1 : 0);
            assert.ok(chosen >= other, hex);
        }
    });

    it("cardColors combines both", () => {
        assert.deepEqual(cardColors("yellow"), { background: "#FFEB3B", text: TEXT_ON_LIGHT });
        assert.deepEqual(cardColors(undefined), { background: CARD_COLOR_FALLBACK, text: TEXT_ON_LIGHT });
    });
});

describe("resolveMaterialIcon", () => {
    const glyphMap: Record<string, number> = { "shopping-cart": 1, "play-arrow": 2, "3d-rotation": 3, "add": 4 };

    it("converts ligature names and checks the glyph map", () => {
        assert.equal(toVectorIconName("shopping_cart"), "shopping-cart");
        assert.equal(resolveMaterialIcon("shopping_cart", glyphMap), "shopping-cart");
        assert.equal(resolveMaterialIcon("3d_rotation", glyphMap), "3d-rotation");
        assert.equal(resolveMaterialIcon(" Add ", glyphMap), "add");
    });

    it("falls back to play-arrow", () => {
        assert.equal(CARD_ICON_FALLBACK, "play-arrow");
        assert.equal(resolveMaterialIcon("no_such_icon", glyphMap), "play-arrow");
        assert.equal(resolveMaterialIcon(undefined, glyphMap), "play-arrow");
        assert.equal(resolveMaterialIcon("", glyphMap), "play-arrow");
        assert.equal(resolveMaterialIcon("constructor", glyphMap), "play-arrow");
        assert.equal(resolveMaterialIcon("nope", glyphMap, "add"), "add");
    });
});
