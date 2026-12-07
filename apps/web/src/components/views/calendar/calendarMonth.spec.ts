import { describe, expect, it } from "vitest";
import { toInstant, type Day } from "herp-times";
import { windowDaysOf } from "../time/viewDays";
import { layoutMonthWeek, monthWeeksOf, type ICalendarMonthWeek } from "./calendarMonth";
import type { ICalendarOccurrence, ICalendarPlacedBar } from "./calendarTypes";

/**
 * @file Unit tests of the month view layout. monthWeeksOf splits the 42 days of the grid into rows
 * (also with hidden weekends), packs the bars of each row into lanes and lists the timed entries of
 * one day as items. layoutMonthWeek fits a row into a number of text rows per cell, with "+N" for
 * the entries that do not fit. Everything works on local texts and days, so the results are the
 * same in every process zone (TZ=America/Los_Angeles, TZ=Pacific/Auckland).
 */

const ZONE = "Europe/Berlin";
const TODAY: Day = "2026-11-25";

/** The month grid of November 2026: Monday 2026-10-26 to Sunday 2026-12-06. */
const GRID = windowDaysOf("2026-10-26", 42, TODAY);
/** The same grid without Saturday and Sunday. */
const WORK_GRID = windowDaysOf("2026-10-26", 42, TODAY, true);
/** One row: Monday 2026-11-23 to Sunday 2026-11-29. */
const ROW = windowDaysOf("2026-11-23", 7, TODAY);

/** An all-day entry from its first day to the day after its last day. */
function allDay(id: string, startDay: Day, endDay: Day, background = false): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(`${startDay}T00:00`, ZONE),
        end: toInstant(`${endDay}T00:00`, ZONE),
        startLocal: startDay,
        endLocal: endDay,
        allDay: true,
        background,
    };
}

/** A timed entry with local times in ZONE. */
function timed(id: string, startLocal: string, endLocal: string, background = false): ICalendarOccurrence {
    return {
        id,
        hid: id,
        record: { _hid: id },
        start: toInstant(startLocal, ZONE),
        end: toInstant(endLocal, ZONE),
        startLocal,
        endLocal,
        allDay: false,
        background,
    };
}

/** The parts of a bar a test compares. */
function barView(bar: ICalendarPlacedBar) {
    return {
        id: bar.occurrence.id,
        first: bar.firstIndex,
        last: bar.lastIndex,
        lane: bar.lane,
        before: bar.continuesBefore,
        after: bar.continuesAfter,
    };
}

/** The ids of a list of occurrences. */
function ids(occurrences: ReadonlyArray<ICalendarOccurrence>): string[] {
    return occurrences.map((occurrence) => occurrence.id);
}

/** The row that starts on the given day. */
function rowOf(weeks: ICalendarMonthWeek[], firstDay: Day): ICalendarMonthWeek {
    const week = weeks.find((entry) => entry.days[0] === firstDay);
    if (!week) throw new Error(`no row starts on ${firstDay}`);
    return week;
}

describe("monthWeeksOf", () => {
    it("splits a grid of 42 days into six rows of seven days", () => {
        const weeks = monthWeeksOf(GRID, []);
        expect(weeks).toHaveLength(6);
        expect(weeks.map((week) => week.days[0])).toEqual([
            "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30",
        ]);
        expect(weeks.every((week) => week.days.length === 7)).toBe(true);
        expect(weeks[5].days[6]).toBe("2026-12-06");
        // every day has an empty list
        expect(Object.keys(weeks[0].items)).toEqual(weeks[0].days);
        expect(Object.keys(weeks[0].backgroundDays)).toEqual(weeks[0].days);
        expect(weeks[0].bars).toEqual([]);
    });

    it("splits a grid with hidden weekends into six rows of five days", () => {
        const weeks = monthWeeksOf(WORK_GRID, []);
        expect(weeks).toHaveLength(6);
        expect(weeks.every((week) => week.days.length === 5)).toBe(true);
        expect(rowOf(weeks, "2026-11-23").days).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
    });

    it("splits a bar over a row break into one bar per row", () => {
        // Friday 2026-11-27 to Tuesday 2026-12-01
        const weeks = monthWeeksOf(GRID, [allDay("trip", "2026-11-27", "2026-12-02")]);
        expect(rowOf(weeks, "2026-11-23").bars.map(barView)).toEqual([
            { id: "trip", first: 4, last: 6, lane: 0, before: false, after: true },
        ]);
        expect(rowOf(weeks, "2026-11-30").bars.map(barView)).toEqual([
            { id: "trip", first: 0, last: 1, lane: 0, before: true, after: false },
        ]);
        expect(rowOf(weeks, "2026-11-16").bars).toEqual([]);
    });

    it("splits a bar over a row break with hidden weekends", () => {
        const weeks = monthWeeksOf(WORK_GRID, [allDay("trip", "2026-11-27", "2026-12-02")]);
        expect(rowOf(weeks, "2026-11-23").bars.map(barView)).toEqual([
            { id: "trip", first: 4, last: 4, lane: 0, before: false, after: true },
        ]);
        expect(rowOf(weeks, "2026-11-30").bars.map(barView)).toEqual([
            { id: "trip", first: 0, last: 1, lane: 0, before: true, after: false },
        ]);
    });

    it("packs the bars of a row into lanes, the longest first", () => {
        const weeks = monthWeeksOf(GRID, [
            allDay("short", "2026-11-24", "2026-11-25"),
            allDay("long", "2026-11-23", "2026-11-26"),
            allDay("middle", "2026-11-26", "2026-11-28"),
        ]);
        expect(rowOf(weeks, "2026-11-23").bars.map(barView)).toEqual([
            { id: "long", first: 0, last: 2, lane: 0, before: false, after: false },
            { id: "middle", first: 3, last: 4, lane: 0, before: false, after: false },
            { id: "short", first: 1, last: 1, lane: 1, before: false, after: false },
        ]);
    });

    it("makes bars of timed entries that cross midnight or last 24 hours", () => {
        const weeks = monthWeeksOf(GRID, [
            timed("night", "2026-11-24T22:00", "2026-11-25T02:00"),
            timed("wholeDay", "2026-11-26T00:00", "2026-11-27T00:00"),
            timed("toMidnight", "2026-11-27T20:00", "2026-11-28T00:00"),
        ]);
        const row = rowOf(weeks, "2026-11-23");
        expect(row.bars.map(barView)).toEqual([
            { id: "night", first: 1, last: 2, lane: 0, before: false, after: false },
            { id: "wholeDay", first: 3, last: 3, lane: 0, before: false, after: false },
        ]);
        // an end at the next midnight stays on its day
        expect(ids(row.items["2026-11-27"])).toEqual(["toMidnight"]);
        expect(ids(row.items["2026-11-28"])).toEqual([]);
        expect(ids(row.items["2026-11-24"])).toEqual([]);
    });

    it("sorts the items of a day by start, the longer one first", () => {
        const weeks = monthWeeksOf(GRID, [
            timed("late", "2026-11-24T14:00", "2026-11-24T15:00"),
            timed("short", "2026-11-24T09:00", "2026-11-24T09:30"),
            timed("long", "2026-11-24T09:00", "2026-11-24T12:00"),
            timed("other", "2026-11-25T08:00", "2026-11-25T09:00"),
        ]);
        const row = rowOf(weeks, "2026-11-23");
        expect(ids(row.items["2026-11-24"])).toEqual(["long", "short", "late"]);
        expect(ids(row.items["2026-11-25"])).toEqual(["other"]);
        expect(row.bars).toEqual([]);
    });

    it("leaves out items on hidden weekend days and entries outside the grid", () => {
        const weeks = monthWeeksOf(WORK_GRID, [
            timed("saturday", "2026-11-28T10:00", "2026-11-28T11:00"),
            allDay("sunday", "2026-11-29", "2026-11-30"),
            allDay("later", "2026-12-10", "2026-12-12"),
        ]);
        for (const week of weeks) {
            expect(week.bars).toEqual([]);
            expect(Object.values(week.items).flat()).toEqual([]);
        }
    });

    it("keeps background entries out of bars and items, all-day ones tint their days", () => {
        const weeks = monthWeeksOf(WORK_GRID, [
            // Friday 2026-11-27 to Monday 2026-11-30
            allDay("holiday", "2026-11-27", "2026-12-01", true),
            timed("shift", "2026-11-24T08:00", "2026-11-24T16:00", true),
            timed("longShift", "2026-11-24T08:00", "2026-11-25T20:00", true),
        ]);
        const row = rowOf(weeks, "2026-11-23");
        const next = rowOf(weeks, "2026-11-30");
        expect(row.bars).toEqual([]);
        expect(next.bars).toEqual([]);
        expect(Object.values(row.items).flat()).toEqual([]);
        expect(ids(row.backgroundDays["2026-11-27"])).toEqual(["holiday"]);
        expect(ids(row.backgroundDays["2026-11-26"])).toEqual([]);
        expect(ids(row.backgroundDays["2026-11-24"])).toEqual([]);
        expect(ids(next.backgroundDays["2026-11-30"])).toEqual(["holiday"]);
        expect(ids(next.backgroundDays["2026-12-01"])).toEqual([]);
    });
});

describe("layoutMonthWeek", () => {
    /** The one row of ROW with the given entries. */
    function weekOf(occurrences: ICalendarOccurrence[]): ICalendarMonthWeek {
        const weeks = monthWeeksOf(ROW, occurrences);
        expect(weeks).toHaveLength(1);
        return weeks[0];
    }

    it("shows every lane and item when no day overflows", () => {
        const week = weekOf([
            allDay("a", "2026-11-23", "2026-11-26"),
            allDay("b", "2026-11-24", "2026-11-25"),
            timed("x", "2026-11-24T09:00", "2026-11-24T10:00"),
            timed("y", "2026-11-24T11:00", "2026-11-24T12:00"),
        ]);
        const layout = layoutMonthWeek(week, 4);
        expect(layout.barRows).toBe(2);
        expect(layout.bars.map((bar) => bar.occurrence.id)).toEqual(["a", "b"]);
        expect(ids(layout.cells["2026-11-24"].items)).toEqual(["x", "y"]);
        for (const day of week.days) expect(layout.cells[day].hidden).toBe(0);
    });

    it("keeps the last text row for \"+N\" on a day that overflows", () => {
        const week = weekOf([
            allDay("a", "2026-11-23", "2026-11-26"),
            allDay("b", "2026-11-23", "2026-11-25"),
            timed("w1", "2026-11-25T08:00", "2026-11-25T09:00"),
            timed("w2", "2026-11-25T10:00", "2026-11-25T11:00"),
            timed("w3", "2026-11-25T12:00", "2026-11-25T13:00"),
            timed("t1", "2026-11-26T08:00", "2026-11-26T09:00"),
            timed("t2", "2026-11-26T10:00", "2026-11-26T11:00"),
        ]);
        const layout = layoutMonthWeek(week, 4);
        // two lanes fit into the three rows above "+N"
        expect(layout.barRows).toBe(2);
        expect(layout.bars.map((bar) => bar.occurrence.id)).toEqual(["a", "b"]);
        // Wednesday needs 2 + 3 rows: one item and "+2"
        expect(ids(layout.cells["2026-11-25"].items)).toEqual(["w1"]);
        expect(layout.cells["2026-11-25"].hidden).toBe(2);
        // Thursday fits its two items into the rows below the lanes
        expect(ids(layout.cells["2026-11-26"].items)).toEqual(["t1", "t2"]);
        expect(layout.cells["2026-11-26"].hidden).toBe(0);
        expect(layout.cells["2026-11-23"].hidden).toBe(0);
    });

    it("shows at most rows - 1 lanes in an overflowing row, and counts the hidden bars of a day", () => {
        const week = weekOf([
            allDay("a", "2026-11-23", "2026-11-28"),
            allDay("b", "2026-11-23", "2026-11-26"),
            allDay("c", "2026-11-23", "2026-11-25"),
            timed("f1", "2026-11-27T08:00", "2026-11-27T09:00"),
            timed("f2", "2026-11-27T10:00", "2026-11-27T11:00"),
        ]);
        const layout = layoutMonthWeek(week, 3);
        expect(layout.barRows).toBe(2);
        expect(layout.bars.map((bar) => bar.occurrence.id)).toEqual(["a", "b"]);
        // Monday has only a hidden bar
        expect(layout.cells["2026-11-23"].items).toEqual([]);
        expect(layout.cells["2026-11-23"].hidden).toBe(1);
        expect(layout.cells["2026-11-24"].hidden).toBe(1);
        expect(layout.cells["2026-11-25"].hidden).toBe(0);
        // Friday has one row left for items, the second item goes into "+1"
        expect(ids(layout.cells["2026-11-27"].items)).toEqual([]);
        expect(layout.cells["2026-11-27"].hidden).toBe(2);
        // with one text row no lane shows
        const tiny = layoutMonthWeek(week, 1);
        expect(tiny.barRows).toBe(0);
        expect(tiny.bars).toEqual([]);
        expect(tiny.cells["2026-11-23"].hidden).toBe(3);
    });

    it("shows the items of a day that does not overflow in all rows below the lanes", () => {
        const week = weekOf([
            allDay("a", "2026-11-23", "2026-11-28"),
            allDay("b", "2026-11-23", "2026-11-26"),
            allDay("c", "2026-11-23", "2026-11-25"),
            timed("f1", "2026-11-27T08:00", "2026-11-27T09:00"),
        ]);
        const layout = layoutMonthWeek(week, 3);
        expect(layout.barRows).toBe(2);
        expect(ids(layout.cells["2026-11-27"].items)).toEqual(["f1"]);
        expect(layout.cells["2026-11-27"].hidden).toBe(0);
        expect(layout.cells["2026-11-23"].hidden).toBe(1);
    });

    it("lists every entry of a day for the popover, all-day first and then by start", () => {
        const week = weekOf([
            timed("late", "2026-11-24T10:00", "2026-11-24T11:00"),
            timed("early", "2026-11-24T08:00", "2026-11-24T09:00"),
            timed("night", "2026-11-23T22:00", "2026-11-24T03:00"),
            allDay("today", "2026-11-24", "2026-11-25"),
            allDay("week", "2026-11-23", "2026-11-26"),
            allDay("other", "2026-11-26", "2026-11-27"),
        ]);
        const layout = layoutMonthWeek(week, 10);
        expect(ids(layout.cells["2026-11-24"].all)).toEqual(["week", "today", "night", "early", "late"]);
        expect(ids(layout.cells["2026-11-24"].items)).toEqual(["early", "late"]);
        expect(ids(layout.cells["2026-11-29"].all)).toEqual([]);
    });

    it("gives an empty row no lanes and no hidden entries", () => {
        const layout = layoutMonthWeek(weekOf([]), 3);
        expect(layout.barRows).toBe(0);
        expect(layout.bars).toEqual([]);
        expect(Object.keys(layout.cells)).toEqual(ROW.map((entry) => entry.day));
        expect(layout.cells["2026-11-23"]).toEqual({ items: [], hidden: 0, all: [] });
    });
});
