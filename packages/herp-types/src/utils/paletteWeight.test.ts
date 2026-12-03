import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PALETTE_ENTRY_WEIGHT_DEFAULT, PALETTE_ENTRY_WEIGHT_MAX, PALETTE_ENTRY_WEIGHT_MIN, isValidPaletteWeight } from "./paletteWeight.js";

/**
 * @file Specs of the weight of an app's palette entry: a whole number from 0 to 800, higher lists
 * higher. Without one an entry gets 500, which lists it above navigation (400) and records (300).
 */

describe("isValidPaletteWeight", () => {
    it("takes whole numbers from 0 to 800", () => {
        for (const weight of [0, 1, 300, 500, 800]) {
            assert.equal(isValidPaletteWeight(weight), true, String(weight));
        }
    });

    it("refuses anything else", () => {
        for (const weight of [-1, 801, 1.5, Number.NaN, Number.POSITIVE_INFINITY, "500", null, undefined]) {
            assert.equal(isValidPaletteWeight(weight), false, String(weight));
        }
    });

    it("names its range and the default", () => {
        assert.deepEqual([PALETTE_ENTRY_WEIGHT_MIN, PALETTE_ENTRY_WEIGHT_DEFAULT, PALETTE_ENTRY_WEIGHT_MAX], [0, 500, 800]);
    });
});
