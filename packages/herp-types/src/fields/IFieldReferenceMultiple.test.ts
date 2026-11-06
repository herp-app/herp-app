import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { referenceMultipleAccepts, referenceMultipleAcceptsAnyContent } from "../types.js";

/**
 * @file Covers the `referenceMultiple` type rule: no `references` (unset or empty) accepts any
 * content entity and nothing else, a list accepts exactly its types.
 */

describe("referenceMultipleAccepts", () => {
    it("accepts any content entity when no type is listed", () => {
        for (const references of [undefined, []]) {
            assert.equal(referenceMultipleAcceptsAnyContent(references), true);
            assert.equal(referenceMultipleAccepts(references, "Content__crm__customers"), true);
            assert.equal(referenceMultipleAccepts(references, "Content__system__assets"), true);
            assert.equal(referenceMultipleAccepts(references, "Field__string"), false);
            assert.equal(referenceMultipleAccepts(references, "Content__crm"), false);
            assert.equal(referenceMultipleAccepts(references, "Content"), false);
        }
    });

    it("accepts exactly the listed types otherwise", () => {
        const references = [{ type: "Content__crm__customers" }, { type: "Field__string" }];
        assert.equal(referenceMultipleAcceptsAnyContent(references), false);
        assert.equal(referenceMultipleAccepts(references, "Content__crm__customers"), true);
        assert.equal(referenceMultipleAccepts(references, "Field__string"), true);
        assert.equal(referenceMultipleAccepts(references, "Content__sales__orders"), false);
    });
});
