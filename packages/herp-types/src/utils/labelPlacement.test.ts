import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveLabelPlacement } from "./labelPlacement.js";
import { DEFAULT_LABEL_PLACEMENT } from "../IFields.js";

/**
 * @file Specs of `resolveLabelPlacement`: instance beats a concrete type default, which beats the
 * container proposal, which beats the system default; `inherit` and null fall through.
 */

describe("resolveLabelPlacement", () => {
    it("prefers the explicit instance setting", () => {
        assert.equal(resolveLabelPlacement({ instance: "left", type: "top", proposal: "top" }), "left");
        assert.equal(resolveLabelPlacement({ instance: "top", type: "left", proposal: "left" }), "top");
    });

    it("takes a concrete widget type default over the container proposal", () => {
        assert.equal(resolveLabelPlacement({ type: "left", proposal: "top" }), "left");
        assert.equal(resolveLabelPlacement({ instance: null, type: "top", proposal: "left" }), "top");
    });

    it("lets an inherit type default fall through to the proposal", () => {
        assert.equal(resolveLabelPlacement({ type: "inherit", proposal: "left" }), "left");
        assert.equal(resolveLabelPlacement({ type: null, proposal: "left" }), "left");
    });

    it("falls back to the one system default", () => {
        assert.equal(DEFAULT_LABEL_PLACEMENT, "top");
        assert.equal(resolveLabelPlacement({}), DEFAULT_LABEL_PLACEMENT);
        assert.equal(resolveLabelPlacement({ instance: null, type: "inherit", proposal: null }), DEFAULT_LABEL_PLACEMENT);
    });
});
