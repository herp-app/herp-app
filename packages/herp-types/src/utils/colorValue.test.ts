import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COLOR_PALETTE_NAMES, COLOR_THEME_ROLES, isColorValue } from "./colorValue.js";

/**
 * @file Tests of isColorValue: which colour values a chip or badge accepts.
 */

describe("isColorValue", () => {
    it("accepts a six digit hex in any case", () => {
        assert.equal(isColorValue("#1a2B3c"), true);
        assert.equal(isColorValue("#FFFFFF"), true);
    });

    it("accepts every theme role and MUI colour name", () => {
        for (const name of [...COLOR_THEME_ROLES, ...COLOR_PALETTE_NAMES]) {
            assert.equal(isColorValue(name), true, name);
        }
    });

    it("refuses short or long hex values, css names and other text", () => {
        for (const value of ["#fff", "#1234567", "1a2b3c", "rgb(0,0,0)", "Red", "common", "error", "", " red"]) {
            assert.equal(isColorValue(value), false, value);
        }
    });

    it("refuses values that are not strings", () => {
        for (const value of [undefined, null, 5, {}, ["red"]]) {
            assert.equal(isColorValue(value), false);
        }
    });
});
