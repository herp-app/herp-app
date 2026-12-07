import { describe, expect, it } from "vitest";
import { getPaletteSources, registerPaletteSource } from "./registry";

/**
 * @file Specs of the palette's source registry: the sources come ordered by weight, the highest
 * first, sources without one count as 0, and ties keep the order they were registered in. A source
 * registered again under its id takes the old one's place.
 */

describe("registry", () => {
    it("hands out the sources by weight, the highest first, ties in registration order", () => {
        registerPaletteSource({ id: "spec-low", weight: 100, search: () => [] });
        registerPaletteSource({ id: "spec-none", search: () => [] });
        registerPaletteSource({ id: "spec-high", weight: 900, search: () => [] });
        registerPaletteSource({ id: "spec-mid-a", weight: 400, search: () => [] });
        registerPaletteSource({ id: "spec-mid-b", weight: 400, search: () => [] });
        registerPaletteSource({ id: "spec-low", weight: 50, search: () => [] });

        expect(getPaletteSources().map((source) => source.id)).toEqual(["spec-high", "spec-mid-a", "spec-mid-b", "spec-low", "spec-none"]);
    });
});
