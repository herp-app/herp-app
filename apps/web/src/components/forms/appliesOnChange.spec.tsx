import { describe, expect, it } from "vitest";
import { resolveAppliesOnChange } from "./appliesOnChange";

/**
 * @file Specs of whether a form applies a change at once (then a boolean is a switch) or saves it
 * later through a submit (then a checkbox): an explicit host choice wins; a form with a submit
 * saves later; a form without one takes the enclosing form's way, and at the root applies at once.
 */

describe("resolveAppliesOnChange", () => {
    it("takes the host's explicit choice first", () => {
        expect(resolveAppliesOnChange({ explicit: true, hasSubmit: true, enclosing: false })).toBe(true);
        expect(resolveAppliesOnChange({ explicit: false, hasSubmit: false, enclosing: true })).toBe(false);
    });

    it("saves later when the form has a submit", () => {
        expect(resolveAppliesOnChange({ explicit: undefined, hasSubmit: true, enclosing: true })).toBe(false);
    });

    it("takes the enclosing form's way without a submit", () => {
        expect(resolveAppliesOnChange({ explicit: undefined, hasSubmit: false, enclosing: false })).toBe(false);
        expect(resolveAppliesOnChange({ explicit: undefined, hasSubmit: false, enclosing: true })).toBe(true);
    });

    it("applies at once at the root without a submit", () => {
        expect(resolveAppliesOnChange({ explicit: undefined, hasSubmit: false, enclosing: undefined })).toBe(true);
    });
});
