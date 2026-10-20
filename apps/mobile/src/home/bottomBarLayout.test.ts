import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
    CAPSULE_HEIGHT,
    FLOATING_BAR_TOP_GAP,
    FLOATING_CONTENT_GAP,
    estimatedFloatingBarHeight,
    floatingBarBottomGap,
    floatingContentPadding,
} from "./bottomBarLayout";

/**
 * @file Tests of the floating glass bar geometry: the gap below the bubbles, the estimated bar
 * height and the home content padding that keeps the last card above the bubbles and a shown
 * status strip.
 */

describe("floatingBarBottomGap", () => {
    it("sits slightly into the home-indicator area", () => {
        assert.equal(floatingBarBottomGap(34), 30);
    });
    it("keeps a minimum gap on devices without a bottom inset", () => {
        assert.equal(floatingBarBottomGap(0), 8);
        assert.equal(floatingBarBottomGap(10), 8);
    });
});

describe("estimatedFloatingBarHeight", () => {
    it("adds the top gap, the bubbles and the bottom gap", () => {
        assert.equal(estimatedFloatingBarHeight(34), FLOATING_BAR_TOP_GAP + CAPSULE_HEIGHT + 30);
    });
});

describe("floatingContentPadding", () => {
    it("uses the bar estimate until the dock has been measured", () => {
        assert.equal(floatingContentPadding(undefined, 34), estimatedFloatingBarHeight(34) + FLOATING_CONTENT_GAP);
        assert.equal(floatingContentPadding(0, 34), estimatedFloatingBarHeight(34) + FLOATING_CONTENT_GAP);
    });
    it("follows the measured height (larger text grows the bubbles)", () => {
        assert.equal(floatingContentPadding(120, 34), 120 + FLOATING_CONTENT_GAP);
    });
    it("grows with a status strip shown above the bubbles", () => {
        const bar = estimatedFloatingBarHeight(34);
        const strip = 72;
        assert.equal(floatingContentPadding(bar + strip, 34), bar + strip + FLOATING_CONTENT_GAP);
        assert.ok(floatingContentPadding(bar + strip, 34) > floatingContentPadding(bar, 34));
    });
    it("rounds fractional layout heights up so nothing peeks out under the bar", () => {
        assert.equal(floatingContentPadding(90.33, 34), 91 + FLOATING_CONTENT_GAP);
    });
    it("always clears the whole bubble row", () => {
        for (const inset of [0, 20, 34, 48]) {
            assert.ok(floatingContentPadding(undefined, inset) > CAPSULE_HEIGHT + floatingBarBottomGap(inset));
        }
    });
});
