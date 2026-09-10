import { deriveTypeChips, fallbackTypeLabel, splitTypeKey, toSearchType } from "./typeChips";
import { normalizeSourceAnswer } from "./mergeSourceItems";

/**
 * Locks how the command palette derives its type chips: from the per-type
 * totals of the search, so a type whose hits did not make it onto the page
 * still gets a chip, and one large type cannot hide the others.
 */
describe("deriveTypeChips", () => {
    it("lists every type with hits, most hits first, with its count", () => {
        const chips = deriveTypeChips({ system__assets: 632, masterdata__productVariant: 85, masterdata__product: 3 });
        expect(chips).toEqual([
            { type: "system__assets", count: 632 },
            { type: "masterdata__productVariant", count: 85 },
            { type: "masterdata__product", count: 3 },
        ]);
    });

    it("leaves out types without hits and keeps the reported order on ties", () => {
        const chips = deriveTypeChips({ crm__customer: 2, sales__order: 0, masterdata__machine: 2 });
        expect(chips.map((c) => c.type)).toEqual(["crm__customer", "masterdata__machine"]);
    });

    it("yields no chips without totals", () => {
        expect(deriveTypeChips(undefined)).toEqual([]);
        expect(deriveTypeChips({})).toEqual([]);
    });
});

describe("type keys", () => {
    it("splits a bundle__entity key and maps it to the search endpoint's form", () => {
        expect(splitTypeKey("masterdata__productVariant")).toEqual({ bundle: "masterdata", entity: "productVariant" });
        expect(toSearchType("masterdata__productVariant")).toBe("masterdata/productVariant");
    });

    it("rejects keys that are not bundle__entity", () => {
        expect(splitTypeKey("productVariant")).toBeUndefined();
        expect(splitTypeKey("Content__foo__bar")).toBeUndefined();
        expect(toSearchType("productVariant")).toBeUndefined();
    });

    it("falls back to the capitalized entity name as label", () => {
        expect(fallbackTypeLabel("masterdata__productVariant")).toBe("ProductVariant");
        expect(fallbackTypeLabel("order")).toBe("Order");
    });
});

describe("normalizeSourceAnswer", () => {
    it("wraps a bare items array and passes an object answer through", () => {
        const noop = (): void => undefined;
        const items = [{ id: "a", label: "a", group: "Records", execute: noop }];
        expect(normalizeSourceAnswer(items)).toEqual({ items });
        const answer = { items, typeCounts: { crm__customer: 1 } };
        expect(normalizeSourceAnswer(answer)).toBe(answer);
    });
});
