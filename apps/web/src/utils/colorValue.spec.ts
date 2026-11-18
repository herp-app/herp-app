import { describe, expect, it } from "vitest";
import { COLOR_ACCENT_NAMES, LEGACY_COLOR_ALIASES } from "herp-types/utils";
import { ACCENT_ALIASES, ACCENT_COLORS } from "herp-ui";
import { chipColorOf, cssColorOf } from "./colorValue";

/**
 * @file Tests of the colour helpers of the web: a stored colour becomes the token colour of its herp-ui
 * colour (semantic names and older MUI names included) or stays a hex, and a value that is no colour
 * gives nothing, so it never reaches a style. Also checks that herp-types and the herp-ui kit name the
 * same ten colours and map the older MUI names the same way.
 */

describe("cssColorOf", () => {
    it("gives the token fill of a herp-ui colour", () => {
        expect(cssColorOf("teal")).toBe("var(--herp-color-accent-teal-fill)");
        expect(cssColorOf("primary")).toBe("var(--herp-color-accent-primary-fill)");
    });

    it("gives the token fill of the colour a semantic name shows", () => {
        expect(cssColorOf("info")).toBe("var(--herp-color-accent-primary-fill)");
        expect(cssColorOf("success")).toBe("var(--herp-color-accent-green-fill)");
        expect(cssColorOf("warning")).toBe("var(--herp-color-accent-amber-fill)");
        expect(cssColorOf("error")).toBe("var(--herp-color-accent-red-fill)");
    });

    it("gives the token fill of the herp-ui colour an older MUI name became", () => {
        expect(cssColorOf("orange")).toBe("var(--herp-color-accent-amber-fill)");
        expect(cssColorOf("blueGrey")).toBe("var(--herp-color-accent-grey-fill)");
    });

    it("keeps a hex as it is", () => {
        expect(cssColorOf("#c0392b")).toBe("#c0392b");
    });

    it("gives nothing for no colour or a value that is no colour", () => {
        for (const value of [undefined, null, "", "crimson", "#fff", "constructor", "#000;}body{x", "#000000;background-image:url(x)", 5]) {
            expect(cssColorOf(value)).toBeUndefined();
        }
    });
});

describe("chipColorOf", () => {
    it("gives a colour a herp-ui chip shows, in its current form", () => {
        expect(chipColorOf("teal")).toBe("teal");
        expect(chipColorOf("error")).toBe("error");
        expect(chipColorOf("#c0392b")).toBe("#c0392b");
        expect(chipColorOf("deepOrange")).toBe("red");
    });

    it("gives nothing for no colour or a value that is no colour", () => {
        for (const value of [undefined, null, "", "crimson", "constructor", "#000;}body{x"]) {
            expect(chipColorOf(value)).toBeUndefined();
        }
    });
});

describe("herp-types and the herp-ui kit", () => {
    it("name the same ten colours", () => {
        expect([...COLOR_ACCENT_NAMES]).toEqual([...ACCENT_COLORS]);
    });

    it("map the older MUI colour names the same way", () => {
        expect({ ...LEGACY_COLOR_ALIASES }).toEqual({ ...ACCENT_ALIASES });
    });
});
