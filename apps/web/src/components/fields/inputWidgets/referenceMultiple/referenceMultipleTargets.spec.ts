import type { IField } from "herp-types";
import { describe, expect, it } from "vitest";
import {
    ANY_TYPE_SEARCH_LIMIT,
    ANY_TYPE_SEARCH_PER_TYPE,
    buildAnyTypeSearchBody,
    fallbackReferenceTypeLabel,
    groupCandidatesByType,
    referenceTypeOf,
    referenceTypes,
} from "./referenceMultipleTargets";

/**
 * @file Unit tests of the referenceMultiple target helpers: the accepted types (none = any content
 * entity), the type of a stored value, the cross-entity search body and the grouping by type.
 */

const field = (references?: unknown): IField => ({ fieldType: "referenceMultiple", references } as unknown as IField);

describe("referenceMultipleTargets", () => {
    it("reads no types from a field without references (any content entity)", () => {
        expect(referenceTypes(field())).toEqual([]);
        expect(referenceTypes(field(null))).toEqual([]);
        expect(referenceTypes(field([]))).toEqual([]);
    });

    it("keeps the configured types in order, once each", () => {
        expect(referenceTypes(field([
            { type: "Content__sales__orders" },
            { type: "Content__shop__customer", path: "x" },
            { type: "Content__sales__orders" },
            {},
        ]))).toEqual(["Content__sales__orders", "Content__shop__customer"]);
    });

    it("reads the type of a stored value", () => {
        expect(referenceTypeOf("Content__sales__orders.65f000000000000000000001")).toBe("Content__sales__orders");
        expect(referenceTypeOf({ _hid: "View.65f000000000000000000001" })).toBe("View");
        expect(referenceTypeOf("")).toBeUndefined();
        expect(referenceTypeOf(null)).toBeUndefined();
    });

    it("falls back to the entity name for a content type, the type itself otherwise", () => {
        expect(fallbackReferenceTypeLabel("Content__sales__orders")).toBe("Orders");
        expect(fallbackReferenceTypeLabel("Entity")).toBe("Entity");
    });

    it("searches every search-enabled entity, a share per entity, and nothing without a term", () => {
        expect(buildAnyTypeSearchBody("  acme ")).toEqual({ q: "acme", limit: ANY_TYPE_SEARCH_LIMIT, perType: ANY_TYPE_SEARCH_PER_TYPE });
        expect(buildAnyTypeSearchBody("   ")).toBeUndefined();
    });

    it("groups candidates by type in order of first appearance, each record once", () => {
        const grouped = groupCandidatesByType([
            { value: "A.1", name: "a1", type: "A" },
            { value: "B.1", name: "b1", type: "B" },
            { value: "A.2", name: "a2", type: "A" },
            { value: "B.1", name: "b1 again", type: "B" },
        ]);
        expect(grouped.map((candidate) => candidate.value)).toEqual(["A.1", "A.2", "B.1"]);
    });
});
