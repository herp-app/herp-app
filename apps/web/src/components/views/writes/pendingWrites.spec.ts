import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import { applyPending, sameFieldValue, stillPending, type IPendingWrite } from "./pendingWrites";

/**
 * @file Unit tests of the pending writes of a view. A change (a drop in the planner) lays its writes
 * over the loaded records at once, so a record does not jump back while the write and the live load
 * run. A write stays until the api said yes and a load shows its values, or until every source has
 * loaded again after the yes. So a record that moves from one list to another does not flash away
 * while only one list has loaded. Dates count as the same moment even when the text differs. A
 * local time without a zone (the start of a date range) is compared as text, so the result is the
 * same in every zone of the process. An object value (a date range) is shown when the loaded object
 * has every key of the wanted one.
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

    it("compares local times without a zone as text, so the browser zone does not matter", () => {
        // each pair lies in a gap of a time change: Berlin, Los Angeles, Auckland
        expect(sameFieldValue("2026-03-29T02:30", "2026-03-29T03:30")).toBe(false);
        expect(sameFieldValue("2026-03-08T02:30", "2026-03-08T03:30")).toBe(false);
        expect(sameFieldValue("2026-09-27T02:30", "2026-09-27T03:30")).toBe(false);
        expect(sameFieldValue("2026-11-26T14:00", "2026-11-26T14:00")).toBe(true);
        expect(sameFieldValue("2026-11-26T14:00", "2026-11-26T14:01")).toBe(false);
    });

    it("counts a local time without seconds as the same as with zero seconds", () => {
        expect(sameFieldValue("2026-11-26T14:00", "2026-11-26T14:00:00")).toBe(true);
        expect(sameFieldValue("2026-11-26T14:00:00.000", "2026-11-26T14:00")).toBe(true);
        expect(sameFieldValue("2026-11-26T14:00:30", "2026-11-26T14:00")).toBe(false);
    });

    it("never counts a local time as the same as a moment", () => {
        expect(sameFieldValue("2026-11-24T06:30", "2026-11-24T06:30:00Z")).toBe(false);
        expect(sameFieldValue("2026-11-24T06:30:00.000Z", "2026-11-24T06:30")).toBe(false);
    });

    it("compares a moment with an offset without a colon", () => {
        expect(sameFieldValue("2026-11-24T07:30:00+0100", "2026-11-24T06:30:00.000Z")).toBe(true);
    });

    describe("object values like a date range", () => {
        const loadedRange = {
            from: "2026-11-24T07:30:00+01:00",
            to: "2026-11-24T09:00:00+01:00",
            timeZone: "Europe/Berlin",
            start: "2026-11-24T06:30:00.000Z",
            end: "2026-11-24T08:00:00.000Z",
            seriesEnd: "2026-11-24T08:00:00.000Z",
        };

        it("shows a wanted object when every key of it shows in the loaded one, derived keys do not matter", () => {
            const wanted = { from: "2026-11-24T06:30:00.000Z", to: "2026-11-24T08:00:00.000Z", timeZone: "Europe/Berlin" };
            expect(sameFieldValue(loadedRange, wanted)).toBe(true);
            expect(sameFieldValue({ ...loadedRange }, { ...loadedRange })).toBe(true);
        });

        it("does not show a wanted object when a key differs", () => {
            expect(sameFieldValue(loadedRange, { from: "2026-11-24T06:45:00.000Z", to: "2026-11-24T08:00:00.000Z" })).toBe(false);
            expect(sameFieldValue(loadedRange, { from: "2026-11-24", to: "2026-11-24T08:00:00.000Z" })).toBe(false);
        });

        it("compares a time zone as text, case-sensitive", () => {
            expect(sameFieldValue(loadedRange, { timeZone: "Europe/Berlin" })).toBe(true);
            expect(sameFieldValue(loadedRange, { timeZone: "europe/berlin" })).toBe(false);
            expect(sameFieldValue(loadedRange, { timeZone: "Europe/Paris" })).toBe(false);
        });

        it("needs a wanted key that the loaded object does not have", () => {
            expect(sameFieldValue(loadedRange, { allDay: true })).toBe(false);
            expect(sameFieldValue({ ...loadedRange, allDay: true }, { allDay: true })).toBe(true);
        });

        it("counts a null key as empty", () => {
            expect(sameFieldValue(loadedRange, { rule: null })).toBe(true);
            expect(sameFieldValue({ ...loadedRange, rule: "" }, { rule: null })).toBe(true);
            expect(sameFieldValue({ ...loadedRange, rule: "FREQ=DAILY" }, { rule: null })).toBe(false);
        });

        it("compares the local times of a date range as text", () => {
            const loaded = { startLocal: "2026-03-29T02:30", endLocal: "2026-03-29T04:00", timeZone: "Europe/Berlin" };
            expect(sameFieldValue(loaded, { startLocal: "2026-03-29T03:30", endLocal: "2026-03-29T04:00" })).toBe(false);
            expect(sameFieldValue(loaded, { startLocal: "2026-03-29T02:30:00", endLocal: "2026-03-29T04:00" })).toBe(true);
        });

        it("compares nested objects the same way", () => {
            const loaded = { range: loadedRange, label: "a" };
            expect(sameFieldValue(loaded, { range: { from: "2026-11-24T06:30:00Z" } })).toBe(true);
            expect(sameFieldValue(loaded, { range: { from: "2026-11-24T06:31:00Z" } })).toBe(false);
            expect(sameFieldValue(loaded, { range: { allDay: false } })).toBe(false);
        });

        it("compares lists item by item with the same length", () => {
            expect(sameFieldValue(["a", "b"], ["a", "b"])).toBe(true);
            expect(sameFieldValue(["a", "b"], ["a"])).toBe(false);
            expect(sameFieldValue([{ at: "2026-11-24T06:30:00Z", extra: 1 }], [{ at: "2026-11-24T07:30:00+01:00" }])).toBe(true);
            expect(sameFieldValue({ 0: "a" }, ["a"])).toBe(false);
        });

        it("does not show a wanted object with a loaded value that is no object", () => {
            expect(sameFieldValue(undefined, { allDay: true })).toBe(false);
            expect(sameFieldValue(null, { from: "2026-11-24T06:30:00Z" })).toBe(false);
            expect(sameFieldValue("2026-11-24T06:30:00Z", { from: "2026-11-24T06:30:00Z" })).toBe(false);
            expect(sameFieldValue({ allDay: true }, true)).toBe(false);
        });

        it("ends an answered write of a date range when a load shows it with its derived keys", () => {
            const pending = [write("1", "a", { when: { from: "2026-11-24T06:30:00.000Z", to: "2026-11-24T08:00:00.000Z" } }, 100)];
            expect(stillPending([{ _hid: "a", when: loadedRange }], pending)).toEqual([]);
            expect(stillPending([{ _hid: "a", when: { ...loadedRange, to: "2026-11-24T10:00:00+01:00" } }], pending)).toBe(pending);
        });
    });
});
