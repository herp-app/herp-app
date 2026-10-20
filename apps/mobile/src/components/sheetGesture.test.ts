import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    contentDragStartAnchor,
    contentDragStep,
    sheetDismissDecision,
    sheetDragOffset,
    velocityPerMs,
    type IContentDragInput,
} from "./sheetGesture";

/**
 * @file Tests of the sheet's pure gesture rules: dismiss threshold by distance and velocity, the
 * velocity unit, drag offset, and when a drag on the content moves the sheet.
 */

describe("sheetDismissDecision", () => {
    it("dismisses past 25 % of a short sheet", () => {
        // 25 % of 300 = 75 < 120
        assert.equal(sheetDismissDecision(76, 0, 300), "dismiss");
        assert.equal(sheetDismissDecision(75, 0, 300), "restore");
    });
    it("caps the distance at 120 for a tall sheet", () => {
        assert.equal(sheetDismissDecision(121, 0, 800), "dismiss");
        assert.equal(sheetDismissDecision(120, 0, 800), "restore");
    });
    it("dismisses on a fast downward flick", () => {
        assert.equal(sheetDismissDecision(10, 0.81, 800), "dismiss");
        assert.equal(sheetDismissDecision(10, 0.8, 800), "restore");
    });
    it("never dismisses an upward or absent drag", () => {
        assert.equal(sheetDismissDecision(-200, 3, 800), "restore");
        assert.equal(sheetDismissDecision(0, 3, 800), "restore");
        assert.equal(sheetDismissDecision(Number.NaN, 3, 800), "restore");
    });
    it("treats an unmeasured sheet as dismissable by any downward drag", () => {
        assert.equal(sheetDismissDecision(1, 0, 0), "dismiss");
    });
});

describe("velocityPerMs", () => {
    it("converts points per second to points per ms", () => {
        assert.equal(velocityPerMs(810), 0.81);
        assert.equal(sheetDismissDecision(10, velocityPerMs(810), 800), "dismiss");
        assert.equal(velocityPerMs(Number.NaN), 0);
    });
});

describe("sheetDragOffset", () => {
    it("follows down, never up", () => {
        assert.equal(sheetDragOffset(42), 42);
        assert.equal(sheetDragOffset(-42), 0);
        assert.equal(sheetDragOffset(Number.NaN), 0);
    });
});

describe("contentDragStartAnchor", () => {
    it("is not engaged while the sheet rests", () => {
        assert.ok(Number.isNaN(contentDragStartAnchor(0)));
        assert.ok(Number.isNaN(contentDragStartAnchor(-3)));
    });
    it("takes a moving sheet where it is", () => {
        const anchor = contentDragStartAnchor(30);
        assert.deepEqual(contentDragStep({ translationY: 0, anchor, scrollY: 0, inputFocused: false }), { offset: 30, anchor: -30 });
        assert.deepEqual(contentDragStep({ translationY: 15, anchor, scrollY: 0, inputFocused: false }), { offset: 45, anchor: -30 });
    });
});

describe("contentDragStep", () => {
    const top: IContentDragInput = { translationY: 20, anchor: Number.NaN, scrollY: 0, inputFocused: false };

    it("engages at the top without a jump, then follows the finger", () => {
        const first = contentDragStep(top);
        assert.deepEqual(first, { offset: 0, anchor: 20 });
        assert.deepEqual(contentDragStep({ ...top, translationY: 70, anchor: first.anchor }), { offset: 50, anchor: 20 });
    });
    it("leaves scrolled content and a focused input to the scroll view", () => {
        assert.deepEqual(contentDragStep({ ...top, scrollY: 1 }), { offset: 0, anchor: Number.NaN });
        assert.deepEqual(contentDragStep({ ...top, inputFocused: true }), { offset: 0, anchor: Number.NaN });
    });
    it("engages mid-drag once the content has scrolled back to the top", () => {
        // The finger scrolled the content down to the top during the first 80 points.
        assert.ok(Number.isNaN(contentDragStep({ ...top, translationY: 60, scrollY: 20 }).anchor));
        const engaged = contentDragStep({ ...top, translationY: 80, scrollY: 0 });
        assert.deepEqual(engaged, { offset: 0, anchor: 80 });
        assert.deepEqual(contentDragStep({ ...top, translationY: 130, anchor: engaged.anchor }), { offset: 50, anchor: 80 });
    });
    it("keeps following an engaged drag even when the scroll offset reports late", () => {
        assert.deepEqual(contentDragStep({ ...top, translationY: 60, anchor: 20, scrollY: 4 }), { offset: 40, anchor: 20 });
    });
    it("disengages when pulled back above the rest position", () => {
        assert.deepEqual(contentDragStep({ ...top, translationY: 10, anchor: 20 }), { offset: 0, anchor: Number.NaN });
    });
    it("ignores a broken translation", () => {
        assert.deepEqual(contentDragStep({ ...top, translationY: Number.NaN, anchor: 20 }), { offset: 0, anchor: Number.NaN });
    });
});
