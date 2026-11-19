import { describe, expect, it } from "vitest";
import { resolveAccentColor } from "./accent";
import { chipColorAttributes } from "../components/Chip/Chip";

/**
 * @file Specs that a colour name which only an object inherits ("constructor", "toString") is no
 * colour: the accent lookup and the chip's semantic names read own keys only, so such a value gives
 * no accent (and no React warning about a function in `data-accent`).
 */

describe("colour lookups", () => {
    it.each(["constructor", "toString", "hasOwnProperty"])("resolveAccentColor(%s) is no accent", (name) => {
        expect(resolveAccentColor(name)).toBeUndefined();
    });

    it.each(["constructor", "toString"])("a chip coloured %s has no accent", (name) => {
        expect(chipColorAttributes(name).accent).toBeUndefined();
    });

    it("still resolves the palette, its aliases and the semantic names", () => {
        expect(resolveAccentColor("teal")).toBe("teal");
        expect(resolveAccentColor("blue")).toBe("primary");
        expect(chipColorAttributes("error").accent).toBe("red");
    });
});
