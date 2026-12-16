import { describe, expect, it } from "@jest/globals";
import { deviationColor, LINKED_COLOR } from "./deviationColor.js";

/**
 * @file Specs of the colours of the price widgets: a deviation below zero is red (sold under the
 * provided price), zero and above green (a margin is good news, never yellow). A linked tier is teal,
 * the dark green of the palette, so it stays apart from the green of a margin.
 */

describe("the colours of the price widgets", () => {
    it("show a deviation red below zero and green from zero on", () => {
        expect(deviationColor(-0.5)).toBe("error");
        expect(deviationColor(0)).toBe("green");
        expect(deviationColor(12)).toBe("green");
    });

    it("show a linked tier in teal, apart from the green of a margin", () => {
        expect(LINKED_COLOR).toBe("teal");
        expect(LINKED_COLOR).not.toBe(deviationColor(12));
    });
});
