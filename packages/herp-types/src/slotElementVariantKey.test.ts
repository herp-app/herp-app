import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import type { ILayoutSlotElement } from "./ILayout.js";
import { slotElementVariantKey } from "./ILayout.js";

/**
 * @file Tests of the key a slot element is told apart by. The `workflowActions` element needs no
 * setting: an empty object still counts as that element.
 */

describe("slotElementVariantKey", () => {
    it("names the element of a mapping by its one key", () => {
        assert.equal(slotElementVariantKey({ timeline: { timelineReference: "Timeline.6b03a0000000000000000001" } }), "timeline");
        assert.equal(slotElementVariantKey({ usages: {} }), "usages");
    });

    it("knows the workflow actions element, also without any setting", () => {
        const element: ILayoutSlotElement = { workflowActions: {} };
        assert.equal(slotElementVariantKey(element), "workflowActions");
    });

    it("answers undefined for an empty element", () => {
        assert.equal(slotElementVariantKey({}), undefined);
        assert.equal(slotElementVariantKey(undefined), undefined);
    });
});
