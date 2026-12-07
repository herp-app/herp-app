import { describe, expect, it } from "vitest";
import { loadRangeOf, monthChunksOf } from "../window/windowChunks";
import {
    backlogFilterOf,
    backlogSortOf,
    overflowDaysOf,
    plannerDateWindowOf,
    rankSortOf,
} from "./plannerQuery";

/**
 * @file Unit tests of the queries of a planner. A dateOnly field loads by a string range and its
 * day is the stored text. A date field loads by the day bounds of the tenant zone and its day is
 * the local day of the stored moment in that zone. The tests also check the days an overflow chunk
 * marks, the backlog filter (only `$exists: false`, never `$eq: null`) and the sorts. All zones are
 * parameters, so test:tz runs this spec also in America/Los_Angeles and Pacific/Auckland with the
 * same results.
 */

const utc = (text: string) => new Date(text);

describe("plannerDateWindowOf with a dateOnly field", () => {
    const window = plannerDateWindowOf({ key: "day", fieldType: "dateOnly", firstDay: "2026-11-23", endDay: "2026-12-21", zone: "Europe/Berlin" });

    it("covers the days from UTC midnight to UTC midnight", () => {
        expect(window.window.start.toISOString()).toBe("2026-11-23T00:00:00.000Z");
        expect(window.window.end.toISOString()).toBe("2026-12-21T00:00:00.000Z");
    });

    it("filters a load range by plain day strings, never by ISO text", () => {
        const november = monthChunksOf(window.window)[0];
        const filter = window.rangeFilter(loadRangeOf(november));
        expect(filter).toEqual({ _hid: "", fields: { day: { $gte: "2026-10-31", $lt: "2026-12-02" } } });
    });

    it("widens a range that does not lie on midnight to whole days", () => {
        const filter = window.rangeFilter({ start: utc("2026-11-23T05:00:00Z"), end: utc("2026-11-24T05:00:00Z") });
        expect(filter.fields).toEqual({ day: { $gte: "2026-11-23", $lt: "2026-11-25" } });
    });

    it("gives the stored day of a record", () => {
        expect(window.dayOf("2026-11-24")).toBe("2026-11-24");
        expect(window.dayOf("2026-11-24T00:00:00.000Z")).toBe("2026-11-24");
    });

    it("gives no day for an empty or unreadable value", () => {
        for (const value of [undefined, null, "", "soon", 42, {}, "2026-13-01x", "2026-11-24x", "2026-02-30"]) {
            expect(window.dayOf(value)).toBeUndefined();
        }
    });

    it("gives the bounds of a day in UTC, always 24 hours", () => {
        const bounds = window.boundsOf("2026-10-25");
        expect(bounds.start.toISOString()).toBe("2026-10-25T00:00:00.000Z");
        expect(bounds.end.toISOString()).toBe("2026-10-26T00:00:00.000Z");
    });
});

describe("plannerDateWindowOf with a date field", () => {
    const berlin = plannerDateWindowOf({ key: "at", fieldType: "date", firstDay: "2026-11-23", endDay: "2026-12-21", zone: "Europe/Berlin" });

    it("covers the days of the tenant zone", () => {
        expect(berlin.window.start.toISOString()).toBe("2026-11-22T23:00:00.000Z");
        expect(berlin.window.end.toISOString()).toBe("2026-12-20T23:00:00.000Z");
    });

    it("filters a load range by ISO moments", () => {
        const filter = berlin.rangeFilter({ start: utc("2026-10-31T00:00:00Z"), end: utc("2026-12-02T00:00:00Z") });
        expect(filter).toEqual({ _hid: "", fields: { at: { $gte: "2026-10-31T00:00:00.000Z", $lt: "2026-12-02T00:00:00.000Z" } } });
    });

    it("gives the local day of a stored moment in the tenant zone", () => {
        expect(berlin.dayOf("2026-11-23T23:30:00Z")).toBe("2026-11-24");
        expect(berlin.dayOf("2026-11-23T22:59:59.999Z")).toBe("2026-11-23");
        expect(berlin.dayOf(utc("2026-11-23T23:00:00Z"))).toBe("2026-11-24");
    });

    it("uses the zone it gets, not the zone of the process", () => {
        const auckland = plannerDateWindowOf({ key: "at", fieldType: "date", firstDay: "2026-11-23", endDay: "2026-12-21", zone: "Pacific/Auckland" });
        const losAngeles = plannerDateWindowOf({ key: "at", fieldType: "date", firstDay: "2026-11-23", endDay: "2026-12-21", zone: "America/Los_Angeles" });
        expect(auckland.dayOf("2026-11-23T12:00:00Z")).toBe("2026-11-24");
        expect(losAngeles.dayOf("2026-11-23T12:00:00Z")).toBe("2026-11-23");
        expect(auckland.window.start.toISOString()).toBe("2026-11-22T11:00:00.000Z");
        expect(losAngeles.window.start.toISOString()).toBe("2026-11-23T08:00:00.000Z");
    });

    it("gives no day for an empty or unreadable value", () => {
        for (const value of [undefined, null, "", "soon", "2026-11-24", {}, true, 42]) {
            expect(berlin.dayOf(value)).toBeUndefined();
        }
    });

    it("gives the 25 hours of the day the clocks go back", () => {
        const bounds = berlin.boundsOf("2026-10-25");
        expect(bounds.start.toISOString()).toBe("2026-10-24T22:00:00.000Z");
        expect(bounds.end.toISOString()).toBe("2026-10-25T23:00:00.000Z");
    });
});

describe("overflowDaysOf", () => {
    const days = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-30", "2026-12-01"];
    const utcDay = { start: utc("2026-11-24T00:00:00Z"), end: utc("2026-11-25T00:00:00Z") };

    it("marks one day for a dateOnly field", () => {
        const window = plannerDateWindowOf({ key: "day", fieldType: "dateOnly", firstDay: "2026-11-23", endDay: "2026-12-07", zone: "Europe/Berlin" });
        expect(overflowDaysOf([utcDay], days, window)).toEqual(["2026-11-24"]);
    });

    it("marks every local day the UTC day overlaps for a date field", () => {
        const window = plannerDateWindowOf({ key: "at", fieldType: "date", firstDay: "2026-11-23", endDay: "2026-12-07", zone: "Europe/Berlin" });
        expect(overflowDaysOf([utcDay], days, window)).toEqual(["2026-11-24", "2026-11-25"]);
    });

    it("marks both days of a month border chunk with its margin day, and only shown days", () => {
        const window = plannerDateWindowOf({ key: "day", fieldType: "dateOnly", firstDay: "2026-11-23", endDay: "2026-12-07", zone: "Europe/Berlin" });
        const border = { start: utc("2026-11-30T00:00:00Z"), end: utc("2026-12-02T00:00:00Z") };
        const outside = { start: utc("2027-01-05T00:00:00Z"), end: utc("2027-01-06T00:00:00Z") };
        expect(overflowDaysOf([outside, border], days, window)).toEqual(["2026-11-30", "2026-12-01"]);
    });

    it("marks nothing without overflow", () => {
        const window = plannerDateWindowOf({ key: "day", fieldType: "dateOnly", firstDay: "2026-11-23", endDay: "2026-12-07", zone: "Europe/Berlin" });
        expect(overflowDaysOf([], days, window)).toEqual([]);
    });
});

describe("backlogFilterOf", () => {
    it("finds a missing date as its own $and branch", () => {
        expect(backlogFilterOf("plannedDate")).toEqual({ _hid: "", fields: { $and: [{ plannedDate: { $exists: false } }] } });
    });

    it("never asks for $eq null, which the api refuses on a date field", () => {
        const text = JSON.stringify(backlogFilterOf("plannedDate"));
        expect(text).not.toContain("$eq");
        expect(text).not.toContain("null");
        expect(text).not.toContain("$or");
    });
});

describe("sorts", () => {
    it("sorts the window by the rank, rising", () => {
        expect(rankSortOf("planRank")).toEqual({ planRank: 1 });
    });

    it("sorts the backlog by the rank without an own sort", () => {
        expect(backlogSortOf(undefined, "planRank")).toEqual({ sort: { planRank: 1 }, byRank: true });
        expect(backlogSortOf("", "planRank")).toEqual({ sort: { planRank: 1 }, byRank: true });
    });

    it("takes the own sort of the backlog", () => {
        expect(backlogSortOf("{\"dueDate\":1}", "planRank")).toEqual({ sort: { dueDate: 1 }, byRank: false });
        expect(backlogSortOf("{\"dueDate\":-1,\"planRank\":1}", "planRank")).toEqual({ sort: { dueDate: -1, planRank: 1 }, byRank: false });
    });

    it("counts an own sort by the rank, rising, as a sort by rank", () => {
        expect(backlogSortOf("{\"planRank\":1}", "planRank")).toEqual({ sort: { planRank: 1 }, byRank: true });
        expect(backlogSortOf("{\"planRank\":-1}", "planRank")).toEqual({ sort: { planRank: -1 }, byRank: false });
    });

    it("falls back to the rank for a sort that is no sort", () => {
        for (const text of ["not json", "[]", "[1]", "{}", "{\"dueDate\":2}", "{\"dueDate\":\"asc\"}", "null", "7"]) {
            expect(backlogSortOf(text, "planRank")).toEqual({ sort: { planRank: 1 }, byRank: true });
        }
    });
});
