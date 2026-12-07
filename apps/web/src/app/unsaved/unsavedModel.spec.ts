import { describe, expect, it } from "vitest";
import { keepable, parentOf, saveOrder, type UnsavedRecord } from "./unsavedModel";

/**
 * @file Specs of the rules of the "Save changes?" question: the order records are saved in (the
 * record column's top level first, the page last), which record another one was opened on, and that
 * a record is kept only together with the records it was opened on.
 */

const record = (id: string, depth: number | null, dock = "column"): UnsavedRecord => ({
    id, title: id, detail: "", depth, dockEntryId: depth === null ? undefined : `${dock}-${depth}`,
});

const ORDER = record("order", null);
/** A form opened right below its field (`inline`), on the page or in a column level. */
const inline = (id: string, depth: number | null): UnsavedRecord => ({ ...record(id, depth), inline: true });
const CUSTOMER = record("customer", 0);
const ADDRESS = record("address", 1);

describe("saveOrder", () => {
    it("saves the column's top level first and the page last", () => {
        expect(saveOrder([ORDER, CUSTOMER, ADDRESS]).map((r) => r.id)).toEqual(["address", "customer", "order"]);
    });

    it("saves a form open below its field before the record it sits in", () => {
        const onPage = inline("pageAddress", null);
        const inColumn = inline("customerContact", 0);
        expect(saveOrder([ORDER, onPage, CUSTOMER, inColumn]).map((r) => r.id)).toEqual(["customerContact", "customer", "pageAddress", "order"]);
    });
});

describe("parentOf", () => {
    it("is the record one level below in the column, none for the page or the first level", () => {
        const all = [ORDER, CUSTOMER, ADDRESS];
        expect(parentOf(ADDRESS, all)?.id).toBe("customer");
        expect(parentOf(CUSTOMER, all)).toBeUndefined();
        expect(parentOf(ORDER, all)).toBeUndefined();
    });

    it("is, for a form open below its field, the record it sits in; on the page none (like the column's first level)", () => {
        const inColumn = inline("customerContact", 0);
        expect(parentOf(inColumn, [ORDER, CUSTOMER, inColumn])?.id).toBe("customer");
        expect(parentOf(inline("pageAddress", null), [ORDER])).toBeUndefined();
        expect(parentOf(ADDRESS, [ORDER, inline("customerContact", 0), CUSTOMER, ADDRESS])?.id).toBe("customer");
    });
});

describe("keepable", () => {
    it("keeps a record only together with the records it was opened on", () => {
        const all = [ORDER, CUSTOMER, ADDRESS];
        expect(keepable(ADDRESS, all, new Set(["order", "customer", "address"]))).toBe(true);
        expect(keepable(ADDRESS, all, new Set(["order", "address"]))).toBe(false);
        expect(keepable(CUSTOMER, all, new Set(["customer"]))).toBe(true);
        expect(keepable(ORDER, all, new Set(["order"]))).toBe(true);
    });

    it("keeps a deeper record when the one below it has nothing unsaved (it is not in the list)", () => {
        expect(keepable(ADDRESS, [ORDER, ADDRESS], new Set(["address"]))).toBe(true);
    });
});
