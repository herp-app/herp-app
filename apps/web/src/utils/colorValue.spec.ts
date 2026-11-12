import { describe, expect, it } from "vitest";
import * as Colors from "@mui/material/colors";
import { contrastText, resolveColorToHex } from "./colorValue";

/**
 * @file Tests of the colour helpers: resolving a stored colour value to a hex (and refusing
 * anything that is not a known colour) and picking a readable text colour on it.
 */

const palette = { primary: { main: "#1976d2" }, secondary: { main: "#9c27b0" } };

describe("resolveColorToHex", () => {
    it("keeps a hex as it is", () => {
        expect(resolveColorToHex("#c0392b", palette)).toBe("#c0392b");
    });

    it("resolves the theme roles against the palette", () => {
        expect(resolveColorToHex("primary", palette)).toBe("#1976d2");
        expect(resolveColorToHex("secondary", palette)).toBe("#9c27b0");
    });

    it("takes shade 500 of a MUI colour name", () => {
        expect(resolveColorToHex("red", palette)).toBe(Colors.red[500]);
        expect(resolveColorToHex("blueGrey", palette)).toBe(Colors.blueGrey[500]);
    });

    it("gives undefined for no colour or an unknown name", () => {
        expect(resolveColorToHex(undefined, palette)).toBeUndefined();
        expect(resolveColorToHex(null, palette)).toBeUndefined();
        expect(resolveColorToHex("", palette)).toBeUndefined();
        expect(resolveColorToHex("crimson", palette)).toBeUndefined();
        expect(resolveColorToHex("common", palette)).toBeUndefined();
    });

    it("lets no value into a style that is not a known color", () => {
        expect(resolveColorToHex("#000;}body{x", palette)).toBeUndefined();
        expect(resolveColorToHex("#000000;background-image:url(x)", palette)).toBeUndefined();
        expect(resolveColorToHex("#fff", palette)).toBeUndefined();
    });
});

describe("contrastText", () => {
    it("puts dark text on a light background and white text on a dark one", () => {
        expect(contrastText("#ffeb3b")).toBe("rgba(0,0,0,0.87)");
        expect(contrastText("#1a237e")).toBe("#fff");
    });

    it("falls back to white for a value it cannot read", () => {
        expect(contrastText("red")).toBe("#fff");
    });
});
