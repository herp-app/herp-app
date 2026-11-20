import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ALL_FILTER_OPERATOR_KEYS, filterOperatorKeysForField, filterOperatorKeysForFieldType } from "./filterOperators.js";

/**
 * @file Tests of the field-aware operator composition: the per-type sets with `$exists` gated on
 * optional fields, and the backwards-reference list (a multiple of `referenceBackwards`), which
 * offers `$exists` as "has / has no referencing record" — it is declared optional, as entity
 * schemas must, and keeps `$exists` even without that flag.
 */

const backwardsList = { fieldType: "multiple", items: { fieldType: "referenceBackwards" } };

describe("filterOperatorKeysForField", () => {
    it("form mode: a backwards-reference list offers $in and $exists, optional or not", () => {
        assert.deepEqual(filterOperatorKeysForField(backwardsList, "form"), ["$in", "$exists"]);
        assert.deepEqual(filterOperatorKeysForField({ ...backwardsList, optional: true }, "form"), ["$in", "$exists"]);
    });

    it("filter mode: a non-optional backwards-reference list keeps $exists in the full set", () => {
        assert.deepEqual(filterOperatorKeysForField(backwardsList, "filter"), ALL_FILTER_OPERATOR_KEYS);
    });

    it("any other field gets the per-type set, with $exists only when optional", () => {
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "multiple", items: { fieldType: "string" } }, "form"), ["$in"]);
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "string" }, "form"), ["$eq", "$regex"]);
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "string", optional: true }, "form"), ["$eq", "$regex", "$exists"]);
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "string" }, "filter"), ALL_FILTER_OPERATOR_KEYS.filter((key) => key !== "$exists"));
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "string", optional: true }, "filter"), ALL_FILTER_OPERATOR_KEYS);
    });

    it("items given by hid (unresolved) are no backwards-reference list", () => {
        assert.deepEqual(filterOperatorKeysForField({ fieldType: "multiple", items: "Field__referenceBackwards.657ae104c395b5ba722ac695" }, "form"), ["$in"]);
    });

    it("leaves the type-only composition unchanged", () => {
        assert.deepEqual(filterOperatorKeysForFieldType("multiple", "form"), ["$in"]);
        assert.deepEqual(filterOperatorKeysForFieldType("string", "form"), ["$eq", "$regex", "$exists"]);
    });
});
