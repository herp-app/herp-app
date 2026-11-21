import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { COLOR_ACCENT_NAMES, COLOR_SEMANTIC_NAMES, LEGACY_COLOR_ALIASES, isColorValue, toColorValue } from "./colorValue.js";

/**
 * @file Tests of the colour values herp stores: `isColorValue` takes the ten herp-ui colours, the four
 * semantic names and a hex `#rrggbb`, nothing else. `toColorValue` turns an older MUI colour name into
 * its herp-ui colour and leaves every other value as it is.
 */

describe("isColorValue", () => {
    it("accepts the ten herp-ui colours", () => {
        assert.deepEqual([...COLOR_ACCENT_NAMES], ["primary", "secondary", "indigo", "teal", "green", "amber", "red", "pink", "brown", "grey"]);
        for (const name of COLOR_ACCENT_NAMES) {
            assert.equal(isColorValue(name), true, name);
        }
    });

    it("accepts the four semantic names", () => {
        assert.deepEqual([...COLOR_SEMANTIC_NAMES], ["info", "success", "warning", "error"]);
        for (const name of COLOR_SEMANTIC_NAMES) {
            assert.equal(isColorValue(name), true, name);
        }
    });

    it("accepts a six digit hex in any case", () => {
        assert.equal(isColorValue("#1a2B3c"), true);
        assert.equal(isColorValue("#FFFFFF"), true);
    });

    it("refuses the older MUI colour names", () => {
        for (const name of Object.keys(LEGACY_COLOR_ALIASES)) {
            assert.equal(isColorValue(name), false, name);
        }
    });

    it("refuses short or long hex values, css names, css code and other text", () => {
        for (const value of ["#fff", "#1234567", "1a2b3c", "rgb(0,0,0)", "Red", "crimson", "common", "", " red", "#000;}body{display:none"]) {
            assert.equal(isColorValue(value), false, value);
        }
    });

    it("refuses names of object members", () => {
        for (const value of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
            assert.equal(isColorValue(value), false, value);
        }
    });

    it("refuses values that are not strings", () => {
        for (const value of [undefined, null, 5, {}, ["red"]]) {
            assert.equal(isColorValue(value), false);
        }
    });
});

describe("toColorValue", () => {
    it("turns every older MUI colour name into a herp-ui colour", () => {
        assert.deepEqual({ ...LEGACY_COLOR_ALIASES }, {
            blue: "primary", lightBlue: "primary", cyan: "teal", purple: "secondary", deepPurple: "secondary",
            lightGreen: "green", lime: "green", yellow: "amber", orange: "amber", deepOrange: "red", blueGrey: "grey",
        });
        for (const [name, accent] of Object.entries(LEGACY_COLOR_ALIASES)) {
            assert.equal(toColorValue(name), accent, name);
            assert.equal(isColorValue(toColorValue(name)), true, name);
        }
    });

    it("leaves valid colours, other text and non-strings as they are", () => {
        for (const value of ["teal", "info", "#1a2b3c", "crimson", "", "constructor", "__proto__", undefined, null, 5]) {
            assert.equal(toColorValue(value), value);
        }
    });
});
