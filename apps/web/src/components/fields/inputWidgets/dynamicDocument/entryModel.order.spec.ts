import type { IField, ISchema } from "herp-types";
import { sortedSchemaEntries } from "herp-core";
import { nextOwnEntryOrder, reorderOwnEntries } from "./entryModel";

/**
 * @file Spec of the order of dynamic schema entries: rewriting it after a drop and the order of a
 * new entry.
 */

/**
 * Locks the explicit-order contract of the schema manager: a drop rewrites
 * `order` on the own entries (a value change the collaboration patch can
 * carry), inherited refinements are left alone, and an appended entry lands
 * after every own one.
 */

const BUNDLE = "Bundle.6124a4aa8788c5b5028d333b";

function entry(name: string, order?: number): IField {
    return {
        _hid: `Field__string.e009611b69054c54567ab6a4`,
        type: "field",
        bundle: BUNDLE,
        fieldType: "string",
        name,
        label: name,
        optional: true,
        ...(order !== undefined ? { order } : {}),
    } as unknown as IField;
}

const orderOf = (schema: ISchema, key: string): number | undefined => (schema[key] as { order?: number }).order;

describe("reorderOwnEntries", () => {

    it("rewrites order 0..n-1 in the dropped order so the sorted rows follow the drop", () => {
        const schema: ISchema = { a: entry("a", 0), b: entry("b", 1), c: entry("c", 2) };
        const next = reorderOwnEntries(schema, new Set(), ["c", "a", "b"]);

        expect(orderOf(next, "c")).toBe(0);
        expect(orderOf(next, "a")).toBe(1);
        expect(orderOf(next, "b")).toBe(2);
        expect(sortedSchemaEntries(next).map(([key]) => key)).toEqual(["c", "a", "b"]);
    });

    it("gives an entry that never had an order one, so the drop is a value change", () => {
        const schema: ISchema = { legacy: entry("legacy"), other: entry("other") };
        const next = reorderOwnEntries(schema, new Set(), ["other", "legacy"]);

        expect(orderOf(next, "other")).toBe(0);
        expect(orderOf(next, "legacy")).toBe(1);
    });

    it("leaves refinements of inherited entries untouched — their position is the parent's", () => {
        const refined = entry("width", 7);
        const schema: ISchema = { width: refined, color: entry("color", 0), size: entry("size", 1) };
        const next = reorderOwnEntries(schema, new Set(["width"]), ["size", "color"]);

        expect(next.width).toBe(refined);
        expect(orderOf(next, "size")).toBe(0);
        expect(orderOf(next, "color")).toBe(1);
    });

    it("keeps own entries that are missing from the drop list, and does not mutate the input", () => {
        const schema: ISchema = { a: entry("a", 0), b: entry("b", 1) };
        const next = reorderOwnEntries(schema, new Set(), ["b"]);

        expect(orderOf(next, "b")).toBe(0);
        expect(next.a).toBe(schema.a);
        expect(orderOf(schema, "b")).toBe(1);
    });
});

describe("nextOwnEntryOrder", () => {

    it("appends after the highest own order, ignoring refinements", () => {
        const schema: ISchema = { width: entry("width", 40), a: entry("a", 2), b: entry("b", 0) };
        expect(nextOwnEntryOrder(schema, new Set(["width"]))).toBe(3);
    });

    it("starts at zero for an empty or unordered map", () => {
        expect(nextOwnEntryOrder({}, new Set())).toBe(0);
        expect(nextOwnEntryOrder({ legacy: entry("legacy") }, new Set())).toBe(0);
    });
});
