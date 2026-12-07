import { describe, expect, it } from "vitest";
import { toInstant, type Day } from "herp-times";
import { lanesOfDays, placeBars } from "./calendarLanes";
import type { ICalendarOccurrence, ICalendarPlacedBar } from "./calendarTypes";

/**
 * @file Unit tests of the bars in the all-day band and in the month rows. The tests check which
 * shown days a bar covers (also over hidden weekends), the marks for a bar that begins before or
 * goes on after the shown days, timed entries of 24 hours and more, the packing into lanes and
 * the lanes used per day. placeBars does not filter background entries, that is the job of the caller. The bars work on local days, so the results are the same in every
 * process zone.
 */

const ZONE = "Europe/Berlin";

/** Monday 2026-11-23 to Sunday 2026-11-29. */
const WEEK: Array<Day> = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"];

/** Two weeks without the weekends: Monday 2026-11-23 to Friday 2026-12-04. */
const WORK_DAYS: Array<Day> = [
    "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
    "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04",
];

/** An all-day entry from its first day to the day after its last day. */
function allDay(id: string, startDay: Day, endDay: Day): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(`${startDay}T00:00`, ZONE),
        end: toInstant(`${endDay}T00:00`, ZONE),
        startLocal: startDay,
        endLocal: endDay,
        allDay: true,
        background: false,
    };
}

/** A timed entry with local times in ZONE. */
function timed(id: string, startLocal: string, endLocal: string): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(startLocal, ZONE),
        end: toInstant(endLocal, ZONE),
        startLocal,
        endLocal,
        allDay: false,
        background: false,
    };
}

/** id, firstIndex, lastIndex, continuesBefore and continuesAfter of each bar. */
function spans(bars: Array<ICalendarPlacedBar>): Array<[string, number, number, boolean, boolean]> {
    return bars.map((bar) => [bar.occurrence.id, bar.firstIndex, bar.lastIndex, bar.continuesBefore, bar.continuesAfter]);
}

/** id and lane of each bar, sorted by id. */
function lanes(bars: Array<ICalendarPlacedBar>): Array<[string, number]> {
    return bars
        .map((bar): [string, number] => [bar.occurrence.id, bar.lane])
        .sort((left, right) => left[0].localeCompare(right[0]));
}

describe("placeBars", () => {
    it("gives nothing for no entries or no days", () => {
        expect(placeBars([], WEEK)).toEqual([]);
        expect(placeBars([allDay("a", "2026-11-24", "2026-11-25")], [])).toEqual([]);
    });

    it("covers the days of an all-day entry, the end day is not part of it", () => {
        const bars = placeBars([allDay("a", "2026-11-24", "2026-11-25"), allDay("b", "2026-11-25", "2026-11-28")], WEEK);
        expect(spans(bars).sort()).toEqual([
            ["a", 1, 1, false, false],
            ["b", 2, 4, false, false],
        ]);
    });

    it("keeps the occurrence", () => {
        const occurrence = allDay("a", "2026-11-24", "2026-11-25");
        expect(placeBars([occurrence], WEEK)[0].occurrence).toBe(occurrence);
    });

    it("marks a bar that begins before the shown days", () => {
        const bars = placeBars([allDay("a", "2026-11-20", "2026-11-25")], WEEK);
        expect(spans(bars)).toEqual([["a", 0, 1, true, false]]);
    });

    it("marks a bar that goes on after the shown days", () => {
        const bars = placeBars([allDay("a", "2026-11-28", "2026-12-02")], WEEK);
        expect(spans(bars)).toEqual([["a", 5, 6, false, true]]);
    });

    it("marks both sides of a bar that is longer than the shown days", () => {
        const bars = placeBars([allDay("a", "2026-11-01", "2026-12-31")], WEEK);
        expect(spans(bars)).toEqual([["a", 0, 6, true, true]]);
    });

    it("leaves out entries outside the shown days", () => {
        const bars = placeBars([allDay("before", "2026-11-20", "2026-11-23"), allDay("after", "2026-11-30", "2026-12-01")], WEEK);
        expect(bars).toEqual([]);
    });

    it("leaves out an entry that lies only on hidden weekend days", () => {
        const bars = placeBars([allDay("a", "2026-11-28", "2026-11-30")], WORK_DAYS);
        expect(bars).toEqual([]);
    });

    it("runs a bar over a hidden weekend without marks", () => {
        // Thursday to Monday: Thursday, Friday and Monday are shown
        const bars = placeBars([allDay("a", "2026-11-26", "2026-12-01")], WORK_DAYS);
        expect(spans(bars)).toEqual([["a", 3, 5, false, false]]);
    });

    it("marks a bar that begins on a hidden Saturday", () => {
        const bars = placeBars([allDay("a", "2026-11-28", "2026-12-02")], WORK_DAYS);
        expect(spans(bars)).toEqual([["a", 5, 6, true, false]]);
    });

    it("marks a bar that ends on a hidden Sunday", () => {
        const bars = placeBars([allDay("a", "2026-11-27", "2026-11-30")], WORK_DAYS.slice(0, 5));
        expect(spans(bars)).toEqual([["a", 4, 4, false, true]]);
    });

    it("covers the local days of a timed entry of 24 hours and more", () => {
        const bars = placeBars([timed("a", "2026-11-24T10:00", "2026-11-26T09:00")], WEEK);
        expect(spans(bars)).toEqual([["a", 1, 3, false, false]]);
    });

    it("does not count the day of a timed end at local midnight", () => {
        const bars = placeBars([timed("a", "2026-11-24T00:00", "2026-11-26T00:00")], WEEK);
        expect(spans(bars)).toEqual([["a", 1, 2, false, false]]);
    });

    it("marks a timed entry that reaches over the shown days", () => {
        const bars = placeBars([timed("a", "2026-11-22T18:00", "2026-11-30T06:00")], WEEK);
        expect(spans(bars)).toEqual([["a", 0, 6, true, true]]);
    });

    it("reads the day of a timed entry with seconds", () => {
        const bars = placeBars([timed("a", "2026-11-24T10:00:30", "2026-11-25T12:00:15")], WEEK);
        expect(spans(bars)).toEqual([["a", 1, 2, false, false]]);
    });

    it("puts bars that do not share a day into the same lane", () => {
        const bars = placeBars([allDay("a", "2026-11-23", "2026-11-25"), allDay("b", "2026-11-25", "2026-11-27")], WEEK);
        expect(lanes(bars)).toEqual([
            ["a", 0],
            ["b", 0],
        ]);
    });

    it("packs the longest bar first, then the next into the lowest free lane", () => {
        const bars = placeBars([
            allDay("a", "2026-11-23", "2026-11-26"), // Monday to Wednesday, 3 days
            allDay("b", "2026-11-24", "2026-11-25"), // Tuesday, 1 day
            allDay("c", "2026-11-24", "2026-11-28"), // Tuesday to Friday, 4 days
            allDay("d", "2026-11-26", "2026-11-27"), // Thursday, 1 day
        ], WEEK);
        expect(lanes(bars)).toEqual([
            ["a", 1],
            ["b", 2],
            ["c", 0],
            ["d", 1],
        ]);
    });

    it("gives the bars out in the packing order", () => {
        const bars = placeBars([
            allDay("short", "2026-11-24", "2026-11-25"),
            allDay("long", "2026-11-23", "2026-11-27"),
        ], WEEK);
        expect(bars.map((bar) => bar.occurrence.id)).toEqual(["long", "short"]);
    });

    it("puts the earlier start first when two bars are as long", () => {
        const bars = placeBars([
            allDay("late", "2026-11-25", "2026-11-27"),
            allDay("early", "2026-11-24", "2026-11-26"),
        ], WEEK);
        expect(lanes(bars)).toEqual([
            ["early", 0],
            ["late", 1],
        ]);
    });

    it("compares the start moments, so an all-day bar comes before a timed bar of the same days", () => {
        // both cover Tuesday and Wednesday. The all-day bar starts at midnight, the timed one at 10:00.
        const bars = placeBars([
            timed("timed", "2026-11-24T10:00", "2026-11-25T12:00"),
            allDay("whole", "2026-11-24", "2026-11-26"),
        ], WEEK);
        expect(lanes(bars)).toEqual([
            ["timed", 1],
            ["whole", 0],
        ]);
    });

    it("puts the smaller id first when length and start are the same", () => {
        const bars = placeBars([allDay("b", "2026-11-24", "2026-11-26"), allDay("a", "2026-11-24", "2026-11-26")], WEEK);
        expect(lanes(bars)).toEqual([
            ["a", 0],
            ["b", 1],
        ]);
    });

    it("measures the length in shown days, not in calendar days", () => {
        // x has four calendar days but only two shown (Friday, Monday). y has three shown days.
        const bars = placeBars([
            allDay("x", "2026-11-27", "2026-12-01"),
            allDay("y", "2026-11-25", "2026-11-28"),
        ], WORK_DAYS);
        expect(lanes(bars)).toEqual([
            ["x", 1],
            ["y", 0],
        ]);
    });

    it("places a background entry like any other, so the caller removes background entries first", () => {
        const band = { ...allDay("band", "2026-11-24", "2026-11-26"), background: true };
        const bars = placeBars([band, allDay("a", "2026-11-24", "2026-11-25")], WEEK);
        expect(lanes(bars)).toEqual([
            ["a", 1],
            ["band", 0],
        ]);
    });
});

describe("lanesOfDays", () => {
    it("gives zero lanes for days without bars", () => {
        expect(lanesOfDays([], 3)).toEqual([0, 0, 0]);
    });

    it("gives the lanes each day needs, up to its highest used lane", () => {
        const bars = placeBars([
            allDay("a", "2026-11-23", "2026-11-26"),
            allDay("b", "2026-11-24", "2026-11-25"),
            allDay("c", "2026-11-24", "2026-11-28"),
            allDay("d", "2026-11-26", "2026-11-27"),
        ], WEEK);
        // Monday has only a, but a lies in lane 1, so Monday needs two lanes
        expect(lanesOfDays(bars, WEEK.length)).toEqual([2, 3, 2, 2, 1, 0, 0]);
    });

    it("ignores bar days outside the day count", () => {
        const bars = placeBars([allDay("a", "2026-11-23", "2026-11-30")], WEEK);
        expect(lanesOfDays(bars, 3)).toEqual([1, 1, 1]);
    });
});
