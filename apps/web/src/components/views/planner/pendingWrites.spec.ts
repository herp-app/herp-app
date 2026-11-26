import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { applyPending, sameFieldValue, stillPending, type IPendingWrite } from "./pendingWrites";

/**
 * @file Unit tests of the pending writes of a planner. A drop lays its writes over the loaded
 * records at once, so a card does not jump back while the write and the live load run. A write
 * stays until the api said yes and a load shows its values, or until every source has loaded again
 * after the yes. So a card that moves from one list to another does not flash away while only one
 * list has loaded. Dates count as the same moment even when the text differs.
 */

const write = (id: string, hid: string, patch: Record<string, unknown>, acknowledgedAt?: number): IPendingWrite => ({ id, hid, patch, acknowledgedAt });

describe("applyPending", () => {
    const records: IValues[] = [
        { _hid: "a", day: "2026-11-20", rank: 1 },
        { _hid: "b", day: "2026-11-21", rank: 2 },
    ];

    it("gives the same list when nothing is pending", () => {
        expect(applyPending(records, [])).toBe(records);
    });

    it("lays a write over its record and leaves the others as they are", () => {
        const shown = applyPending(records, [write("1", "a", { day: "2026-11-24", rank: 1.5, pinned: true })]);
        expect(shown[0]).toEqual({ _hid: "a", day: "2026-11-24", rank: 1.5, pinned: true });
        expect(shown[1]).toBe(records[1]);
        expect(records[0]).toEqual({ _hid: "a", day: "2026-11-20", rank: 1 });
    });

    it("removes a field the write empties with null", () => {
        const shown = applyPending(records, [write("1", "b", { day: null, pinned: false })]);
        expect(shown[1]).toEqual({ _hid: "b", rank: 2, pinned: false });
        expect("day" in shown[1]).toBe(false);
    });

    it("lets a later write of the same record win", () => {
        const shown = applyPending(records, [
            write("1", "a", { day: "2026-11-24", rank: 5 }),
            write("2", "a", { rank: 6 }),
        ]);
        expect(shown[0]).toEqual({ _hid: "a", day: "2026-11-24", rank: 6 });
    });

    it("finds a record whose hid is a loaded object", () => {
        const shown = applyPending([{ _hid: { _hid: "a" }, rank: 1 }], [write("1", "a", { rank: 2 })]);
        expect(shown[0].rank).toBe(2);
    });

    it("gives the same list when no write hits a loaded record", () => {
        expect(applyPending(records, [write("1", "z", { rank: 1 })])).toBe(records);
    });
});

describe("stillPending", () => {
    it("keeps a write the api has not answered, even when a load shows its values", () => {
        const pending = [write("1", "a", { rank: 2 })];
        expect(stillPending([{ _hid: "a", rank: 2 }], pending)).toBe(pending);
        expect(stillPending([{ _hid: "a", rank: 2 }], pending, 500)).toBe(pending);
    });

    it("drops an answered write when a load shows its values", () => {
        const pending = [write("1", "a", { rank: 2, day: "2026-11-24" }, 100), write("2", "b", { rank: 3 })];
        expect(stillPending([{ _hid: "a", rank: 2, day: "2026-11-24" }, { _hid: "b", rank: 1 }], pending)).toEqual([pending[1]]);
    });

    it("keeps an answered write while the load still shows the old values", () => {
        const pending = [write("1", "a", { rank: 2, day: "2026-11-24" }, 100)];
        expect(stillPending([{ _hid: "a", rank: 2, day: "2026-11-20" }], pending)).toBe(pending);
        expect(stillPending([{ _hid: "a", rank: 2, day: "2026-11-20" }], pending, 100)).toBe(pending);
    });

    it("counts a date as the same moment when only the text differs", () => {
        const pending = [write("1", "a", { at: "2026-11-24T06:30:00.000Z" }, 100)];
        expect(stillPending([{ _hid: "a", at: "2026-11-24T07:30:00+01:00" }], pending)).toEqual([]);
    });

    it("counts a missing field as emptied", () => {
        const pending = [write("1", "a", { day: null }, 100)];
        expect(stillPending([{ _hid: "a" }], pending)).toEqual([]);
        expect(stillPending([{ _hid: "a", day: "2026-11-24" }], pending)).toBe(pending);
    });

    it("keeps an answered write of a card between two lists until every list loaded after the answer", () => {
        // the card moved from the backlog to a day, the api said yes at 100
        const pending = [write("1", "x", { day: "2026-11-24", pinned: true, rank: 3 }, 100)];
        // step 1: the backlog loaded again without x, the window chunks still hold the old load
        expect(stillPending([{ _hid: "b", rank: 1 }], pending)).toBe(pending);
        expect(stillPending([{ _hid: "b", rank: 1 }], pending, 90)).toBe(pending);
        expect(stillPending([{ _hid: "b", rank: 1 }], pending, 100)).toBe(pending);
        // step 2: every source loaded after the answer, x is not there (it left the window)
        expect(stillPending([{ _hid: "b", rank: 1 }], pending, 101)).toEqual([]);
        // a write the api has not answered stays
        expect(stillPending([], [write("1", "x", { rank: 2 })], 101)).toHaveLength(1);
    });

    it("drops an answered write once every source loaded after the answer, even when another writer changed it", () => {
        const pending = [write("1", "a", { rank: 2 }, 100), write("2", "b", { rank: 4 }, 200)];
        expect(stillPending([{ _hid: "a", rank: 9 }, { _hid: "b", rank: 1 }], pending, 150)).toEqual([pending[1]]);
    });
});

describe("sameFieldValue", () => {
    it("compares plain values exactly", () => {
        expect(sameFieldValue(2, 2)).toBe(true);
        expect(sameFieldValue(2, 3)).toBe(false);
        expect(sameFieldValue(true, true)).toBe(true);
        expect(sameFieldValue(undefined, false)).toBe(false);
        expect(sameFieldValue("2026-11-24", "2026-11-24")).toBe(true);
    });

    it("counts null as empty", () => {
        expect(sameFieldValue(undefined, null)).toBe(true);
        expect(sameFieldValue(null, null)).toBe(true);
        expect(sameFieldValue("", null)).toBe(true);
        expect(sameFieldValue(0, null)).toBe(false);
    });

    it("compares two date times by their moment, but never a day with a date time", () => {
        expect(sameFieldValue("2026-11-24T06:30:00Z", "2026-11-24T06:30:00.000Z")).toBe(true);
        expect(sameFieldValue("2026-11-24T06:30:00Z", "2026-11-24T06:31:00.000Z")).toBe(false);
        expect(sameFieldValue("2026-11-24", "2026-11-24T00:00:00.000Z")).toBe(false);
        expect(sameFieldValue("soon", "later")).toBe(false);
    });
});
