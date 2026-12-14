import { describe, expect, it } from "vitest";
import { initialViewport } from "./initialViewport";

/**
 * @file Spec of the workflow canvas's starting view: fitted between 60 % and 100 %, a workflow too
 * long for that starts at its left end (the trigger) instead of being centred.
 */

const PADDING = 40;

describe("initialViewport", () => {
    it("never blows a small workflow up beyond 100 %, and centres it", () => {
        const view = initialViewport({ x: 0, y: 0, width: 400, height: 100 }, 1400, 800);
        expect(view.zoom).toBe(1);
        expect(view.x).toBe((1400 - 400) / 2);
        expect(view.y).toBe((800 - 100) / 2);
    });

    it("zooms a mid-sized workflow out just enough to fit", () => {
        const view = initialViewport({ x: 0, y: 0, width: 1720, height: 200 }, 1400, 800);
        expect(view.zoom).toBeCloseTo(1400 / (1720 + 2 * PADDING));
    });

    it("keeps a long workflow at 60 % and starts at its left end", () => {
        const view = initialViewport({ x: 100, y: 50, width: 5000, height: 300 }, 1400, 800);
        expect(view.zoom).toBe(0.6);
        expect(view.x).toBe(PADDING - 100 * 0.6);
        expect(view.y).toBe((800 - 300 * 0.6) / 2 - 50 * 0.6);
    });
});
