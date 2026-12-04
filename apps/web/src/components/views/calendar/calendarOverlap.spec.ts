import { describe, expect, it } from "vitest";
import { placeSegments } from "./calendarOverlap";
import type { ICalendarOccurrence, ICalendarPlacedSegment, ICalendarSegment } from "./calendarTypes";

/**
 * @file Unit tests of the overlap layout of one day in the week and day grid. The tests check the
 * order, the clusters (direct and chained overlap), the first free column, the span to the right,
 * equal starts and short entries with the visual minimum height. Only wall minutes go in, so the
 * results are the same in every process zone.
 */

const DAY = "2026-11-25";

/** "HH:mm" as minutes since midnight. */
function minuteOf(time: string): number {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
}

/** A segment of one entry on DAY. Only the id of the occurrence matters here. */
function segment(id: string, start: string, end: string): ICalendarSegment {
    const occurrence: ICalendarOccurrence = {
        id,
        hid: id,
        record: { _hid: id },
        start: new Date(0),
        end: new Date(0),
        startLocal: `${DAY}T${start}`,
        endLocal: `${DAY}T${end}`,
        allDay: false,
        background: false,
    };
    return {
        occurrence,
        day: DAY,
        startMinute: minuteOf(start),
        endMinute: end === "24:00" ? 1440 : minuteOf(end),
        continuesBefore: false,
        continuesAfter: false,
    };
}

/** id, column, columns and span of each placed segment, in the order they come out. */
function places(placed: Array<ICalendarPlacedSegment>): Array<[string, number, number, number]> {
    return placed.map((entry) => [entry.occurrence.id, entry.column, entry.columns, entry.span]);
}

describe("placeSegments", () => {
    it("gives nothing for no segments", () => {
        expect(placeSegments([])).toEqual([]);
    });

    it("gives a lone segment the full width", () => {
        expect(places(placeSegments([segment("a", "09:00", "10:00")]))).toEqual([["a", 0, 1, 1]]);
    });

    it("keeps the fields of the segment", () => {
        const input = segment("a", "09:00", "10:00");
        const [placed] = placeSegments([input]);
        expect(placed.occurrence).toBe(input.occurrence);
        expect(placed.day).toBe(DAY);
        expect(placed.startMinute).toBe(540);
        expect(placed.endMinute).toBe(600);
    });

    it("sorts by start", () => {
        const placed = placeSegments([segment("late", "14:00", "15:00"), segment("early", "08:00", "09:00")]);
        expect(places(placed)).toEqual([
            ["early", 0, 1, 1],
            ["late", 0, 1, 1],
        ]);
    });

    it("puts two overlapping segments side by side", () => {
        const placed = placeSegments([segment("a", "09:00", "10:00"), segment("b", "09:30", "10:30")]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
        ]);
    });

    it("does not count segments that only touch as overlapping", () => {
        const placed = placeSegments([segment("a", "09:00", "10:00"), segment("b", "10:00", "11:00")]);
        expect(places(placed)).toEqual([
            ["a", 0, 1, 1],
            ["b", 0, 1, 1],
        ]);
    });

    it("puts the longer segment first when two start at the same time", () => {
        const placed = placeSegments([segment("short", "09:00", "09:30"), segment("long", "09:00", "11:00")]);
        expect(places(placed)).toEqual([
            ["long", 0, 2, 1],
            ["short", 1, 2, 1],
        ]);
    });

    it("orders by id when start and end are the same", () => {
        const placed = placeSegments([segment("b", "09:00", "10:00"), segment("a", "09:00", "10:00")]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
        ]);
    });

    it("gives the third segment the first column when it is free again next to the second", () => {
        // a ends at 10:00, so c takes column 0 again. b still runs, so c can not grow.
        const placed = placeSegments([
            segment("a", "09:00", "10:00"),
            segment("b", "09:30", "10:30"),
            segment("c", "10:00", "11:00"),
        ]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
            ["c", 0, 2, 1],
        ]);
    });

    it("keeps a chain of overlaps in one cluster, also when the ends do not overlap each other", () => {
        const placed = placeSegments([
            segment("a", "09:00", "10:00"),
            segment("b", "09:45", "10:45"),
            segment("c", "10:30", "11:30"),
            segment("d", "11:15", "12:00"),
        ]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
            ["c", 0, 2, 1],
            ["d", 1, 2, 1],
        ]);
    });

    it("starts a new cluster after a gap, with its own column count", () => {
        const placed = placeSegments([
            segment("a", "09:00", "10:00"),
            segment("b", "09:00", "10:00"),
            segment("c", "09:00", "10:00"),
            segment("d", "13:00", "14:00"),
        ]);
        expect(places(placed)).toEqual([
            ["a", 0, 3, 1],
            ["b", 1, 3, 1],
            ["c", 2, 3, 1],
            ["d", 0, 1, 1],
        ]);
    });

    it("lets a lone segment next to a stack grow over the free columns on its right", () => {
        // a runs long in column 0. b and c stack next to it. d comes later and is alone next to a.
        const placed = placeSegments([
            segment("a", "09:00", "12:00"),
            segment("b", "09:00", "10:00"),
            segment("c", "09:00", "10:00"),
            segment("d", "10:30", "11:30"),
        ]);
        expect(places(placed)).toEqual([
            ["a", 0, 3, 1],
            ["b", 1, 3, 1],
            ["c", 2, 3, 1],
            ["d", 1, 3, 2],
        ]);
    });

    it("stops the span at the first used column on the right", () => {
        // e takes column 1 after b. c still runs in column 2, so e can not grow, also when column 3 is free.
        const placed = placeSegments([
            segment("a", "09:00", "13:00"),
            segment("b", "09:00", "10:00"),
            segment("c", "09:05", "12:00"),
            segment("d", "09:10", "10:00"),
            segment("e", "10:30", "11:00"),
        ]);
        expect(places(placed)).toEqual([
            ["a", 0, 4, 1],
            ["b", 1, 4, 1],
            ["c", 2, 4, 1],
            ["d", 3, 4, 1],
            ["e", 1, 4, 1],
        ]);
    });

    it("lets an early segment grow over a column that is only used later", () => {
        // e needs column 2 from 09:30 on. b is over at 08:30, so b may use column 2 as well.
        const free = placeSegments([
            segment("a", "08:00", "09:00"),
            segment("b", "08:00", "08:30"),
            segment("c", "08:45", "10:00"),
            segment("d", "09:30", "10:30"),
            segment("e", "09:30", "10:30"),
        ]);
        expect(places(free)).toEqual([
            ["a", 0, 3, 1],
            ["b", 1, 3, 2],
            ["c", 1, 3, 1],
            ["d", 0, 3, 1],
            ["e", 2, 3, 1],
        ]);
    });

    it("uses the visual minimum height for a zero-length segment", () => {
        // a has no length, but it shows 20 minutes high, so b at 09:10 overlaps it
        const placed = placeSegments([segment("a", "09:00", "09:00"), segment("b", "09:10", "09:40")]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
        ]);
    });

    it("uses the visual minimum height for a short segment", () => {
        const placed = placeSegments([segment("a", "09:00", "09:05"), segment("b", "09:15", "09:45")]);
        expect(places(placed)).toEqual([
            ["a", 0, 2, 1],
            ["b", 1, 2, 1],
        ]);
    });

    it("takes a smaller minimum when one is given", () => {
        const placed = placeSegments([segment("a", "09:00", "09:00"), segment("b", "09:10", "09:40")], 5);
        expect(places(placed)).toEqual([
            ["a", 0, 1, 1],
            ["b", 0, 1, 1],
        ]);
    });

    it("does not change the input array", () => {
        const input = [segment("b", "10:00", "11:00"), segment("a", "09:00", "10:30")];
        placeSegments(input);
        expect(input.map((entry) => entry.occurrence.id)).toEqual(["b", "a"]);
    });
});
