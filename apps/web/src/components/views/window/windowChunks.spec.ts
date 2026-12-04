import type { IValues } from "herp-types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
    WINDOW_CHUNK_LIMIT,
    WINDOW_MONTH_LIMIT,
    halveChunk,
    isWindowTooLong,
    leafChunksOf,
    loadRangeOf,
    mergeChunkRecords,
    monthChunksOf,
    neighbourChunksOf,
    type IWindowChunk,
    type IWindowRange,
} from "./windowChunks";

/**
 * @file Unit tests of the chunks a time window loads in. A chunk is one UTC month. The tests check
 * the month borders (a window that ends on a border, a year border, February in a leap year), the
 * cap of 24 months per window, the neighbours, the halves of a chunk down to one day (no gap, no
 * overlap, cut at UTC midnight, also for a chunk that does not start at midnight), the load range
 * one day wider at a month border only and the merge of records without doubles (a record without
 * a hid is always kept). Every test runs in UTC, in America/Los_Angeles and in Pacific/Auckland.
 * The spec sets the zone itself, so it does not depend on the zone of the computer.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** The zones the tests run in, with the offset of January 1 2026 in minutes (getTimezoneOffset). */
const ZONES: Array<[string, number]> = [
    ["UTC", 0],
    ["America/Los_Angeles", 480],
    ["Pacific/Auckland", -780],
];

/** A UTC day, month counted from 1. */
function day(year: number, month: number, date: number): Date {
    return new Date(Date.UTC(year, month - 1, date));
}

function range(start: Date, end: Date): IWindowRange {
    return { start, end };
}

/** The range of a chunk as ISO strings, easy to compare. */
function isoOf(chunk: IWindowRange): [string, string] {
    return [chunk.start.toISOString(), chunk.end.toISOString()];
}

/** The range as "first day..day after the last", easy to read in a failing test. */
function daysText(chunk: IWindowRange): string {
    return `${chunk.start.toISOString().slice(0, 10)}..${chunk.end.toISOString().slice(0, 10)}`;
}

function daysOf(chunk: IWindowRange): number {
    return (chunk.end.getTime() - chunk.start.getTime()) / DAY_MS;
}

function isUtcMidnight(date: Date): boolean {
    return date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
}

/** A chunk of whole days that starts at UTC midnight. The key does not matter for these tests. */
function chunkOfDays(start: Date, days: number): IWindowChunk {
    return { start, end: new Date(start.getTime() + days * DAY_MS), key: `test ${days} days` };
}

/** Halves a chunk again and again until only chunks of one day are left. */
function halveDownToDays(chunk: IWindowChunk): IWindowChunk[] {
    const halves = halveChunk(chunk);
    if (!halves) return [chunk];
    return [...halveDownToDays(halves[0]), ...halveDownToDays(halves[1])];
}

/** The UTC month chunk around a day. */
function monthAround(inside: Date): IWindowChunk {
    return monthChunksOf(range(inside, new Date(inside.getTime() + DAY_MS)))[0];
}

function expectNoGapNoOverlap(parts: IWindowRange[], whole: IWindowRange): void {
    expect(parts[0].start.getTime()).toBe(whole.start.getTime());
    expect(parts[parts.length - 1].end.getTime()).toBe(whole.end.getTime());
    for (let index = 1; index < parts.length; index++) {
        expect(parts[index].start.getTime()).toBe(parts[index - 1].end.getTime());
    }
}

describe.each(ZONES)("in the zone %s", (zone, januaryOffset) => {
    const machineZone = process.env.TZ;
    beforeAll(() => {
        process.env.TZ = zone;
    });
    afterAll(() => {
        if (machineZone === undefined) delete process.env.TZ;
        else process.env.TZ = machineZone;
    });

    it("really runs in this zone", () => {
        expect(new Date(Date.UTC(2026, 0, 1)).getTimezoneOffset()).toBe(januaryOffset);
    });

    describe("WINDOW_CHUNK_LIMIT", () => {
        it("is the list cap of the api", () => {
            expect(WINDOW_CHUNK_LIMIT).toBe(500);
        });
    });

    describe("WINDOW_MONTH_LIMIT", () => {
        it("is two years", () => {
            expect(WINDOW_MONTH_LIMIT).toBe(24);
        });
    });

    describe("monthChunksOf", () => {
        it("gives one month for a window inside one month", () => {
            const chunks = monthChunksOf(range(day(2026, 11, 10), day(2026, 11, 17)));
            expect(chunks.map(isoOf)).toEqual([["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]]);
        });

        it("does not take the next month when the window ends exactly on the month border", () => {
            const chunks = monthChunksOf(range(day(2026, 11, 10), day(2026, 12, 1)));
            expect(chunks.map(isoOf)).toEqual([["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]]);
        });

        it("takes the next month when the window ends one millisecond after the border", () => {
            const chunks = monthChunksOf(range(day(2026, 11, 10), new Date(day(2026, 12, 1).getTime() + 1)));
            expect(chunks.map(isoOf)).toEqual([
                ["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
                ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
            ]);
        });

        it("starts with the month of the start when the window starts exactly on a border", () => {
            const chunks = monthChunksOf(range(day(2026, 12, 1), day(2026, 12, 8)));
            expect(chunks.map(isoOf)).toEqual([["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]]);
        });

        it("goes over a year border", () => {
            const chunks = monthChunksOf(range(day(2026, 12, 28), day(2027, 1, 4)));
            expect(chunks.map(isoOf)).toEqual([
                ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
                ["2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"],
            ]);
        });

        it("gives February 29 days in a leap year and 28 days in a normal year", () => {
            const [leap] = monthChunksOf(range(day(2028, 2, 10), day(2028, 2, 12)));
            expect(isoOf(leap)).toEqual(["2028-02-01T00:00:00.000Z", "2028-03-01T00:00:00.000Z"]);
            expect(daysOf(leap)).toBe(29);
            const [normal] = monthChunksOf(range(day(2027, 2, 10), day(2027, 2, 12)));
            expect(isoOf(normal)).toEqual(["2027-02-01T00:00:00.000Z", "2027-03-01T00:00:00.000Z"]);
            expect(daysOf(normal)).toBe(28);
        });

        it("gives every month of a long window in order, without gaps", () => {
            const window = range(day(2026, 10, 20), day(2027, 1, 10));
            const chunks = monthChunksOf(window);
            expect(chunks.map((chunk) => chunk.start.toISOString().slice(0, 7))).toEqual(["2026-10", "2026-11", "2026-12", "2027-01"]);
            expectNoGapNoOverlap(chunks, range(day(2026, 10, 1), day(2027, 2, 1)));
        });

        it("uses UTC months for a window with times", () => {
            // A November in Berlin starts one hour before the UTC month.
            const chunks = monthChunksOf(range(new Date("2026-10-31T23:00:00.000Z"), new Date("2026-11-30T23:00:00.000Z")));
            expect(chunks.map((chunk) => chunk.start.toISOString().slice(0, 7))).toEqual(["2026-10", "2026-11"]);
        });

        it("gives nothing for an empty or a backwards window", () => {
            expect(monthChunksOf(range(day(2026, 11, 10), day(2026, 11, 10)))).toEqual([]);
            expect(monthChunksOf(range(day(2026, 11, 10), day(2026, 11, 1)))).toEqual([]);
            expect(monthChunksOf(range(new Date(Number.NaN), day(2026, 11, 1)))).toEqual([]);
            expect(monthChunksOf(range(day(2026, 11, 1), new Date(Number.NaN)))).toEqual([]);
        });

        it("gives every month of a window that touches exactly 24 months", () => {
            // Nov 10 2026 to Oct 20 2028 touches Nov 2026 up to Oct 2028.
            const window = range(day(2026, 11, 10), day(2028, 10, 20));
            const chunks = monthChunksOf(window);
            expect(chunks).toHaveLength(24);
            expect(chunks[23].start.toISOString().slice(0, 7)).toBe("2028-10");
            expect(isWindowTooLong(window)).toBe(false);
        });

        it("gives nothing for a window that touches more than 24 months", () => {
            const window = range(day(2026, 11, 10), day(2028, 11, 2));
            expect(isWindowTooLong(window)).toBe(true);
            expect(monthChunksOf(window)).toEqual([]);
            // A window that ends on a month border does not touch the next month.
            expect(isWindowTooLong(range(day(2026, 11, 10), day(2028, 11, 1)))).toBe(false);
            expect(isWindowTooLong(range(day(2026, 11, 10), new Date(day(2028, 11, 1).getTime() + 1)))).toBe(true);
            // A wrong or open window does not build thousands of chunks.
            const centuries = range(new Date(Date.UTC(1900, 0, 1)), new Date(Date.UTC(2100, 0, 1)));
            expect(isWindowTooLong(centuries)).toBe(true);
            expect(monthChunksOf(centuries)).toEqual([]);
        });

        it("does not call an empty, backwards or broken window too long", () => {
            expect(isWindowTooLong(range(day(2026, 11, 10), day(2026, 11, 10)))).toBe(false);
            expect(isWindowTooLong(range(day(2030, 11, 10), day(2026, 11, 1)))).toBe(false);
            expect(isWindowTooLong(range(new Date(Number.NaN), day(2026, 11, 1)))).toBe(false);
        });

        it("gives the same keys for the same months, also from another window", () => {
            const first = monthChunksOf(range(day(2026, 11, 2), day(2026, 11, 9)));
            const second = monthChunksOf(range(day(2026, 11, 23), day(2026, 11, 30)));
            expect(first.map((chunk) => chunk.key)).toEqual(second.map((chunk) => chunk.key));
            const other = monthChunksOf(range(day(2026, 12, 2), day(2026, 12, 9)));
            expect(other[0].key).not.toBe(first[0].key);
        });
    });

    describe("neighbourChunksOf", () => {
        it("gives the month before the first and the month after the last", () => {
            const neighbours = neighbourChunksOf(monthChunksOf(range(day(2026, 11, 10), day(2026, 11, 17))));
            expect(neighbours.map(isoOf)).toEqual([
                ["2026-10-01T00:00:00.000Z", "2026-11-01T00:00:00.000Z"],
                ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
            ]);
        });

        it("goes over a year border on both sides", () => {
            const january = neighbourChunksOf(monthChunksOf(range(day(2027, 1, 10), day(2027, 1, 17))));
            expect(january.map(isoOf)).toEqual([
                ["2026-12-01T00:00:00.000Z", "2027-01-01T00:00:00.000Z"],
                ["2027-02-01T00:00:00.000Z", "2027-03-01T00:00:00.000Z"],
            ]);
            const december = neighbourChunksOf(monthChunksOf(range(day(2026, 12, 10), day(2026, 12, 17))));
            expect(december.map(isoOf)).toEqual([
                ["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"],
                ["2027-01-01T00:00:00.000Z", "2027-02-01T00:00:00.000Z"],
            ]);
        });

        it("gives only the outer months for a window over two months", () => {
            const neighbours = neighbourChunksOf(monthChunksOf(range(day(2026, 12, 28), day(2027, 1, 4))));
            expect(neighbours.map((chunk) => chunk.start.toISOString().slice(0, 7))).toEqual(["2026-11", "2027-02"]);
        });

        it("gives February with its real length as a neighbour", () => {
            const [before, after] = neighbourChunksOf(monthChunksOf(range(day(2028, 1, 10), day(2028, 1, 17))));
            expect(daysOf(before)).toBe(31);
            expect(isoOf(after)).toEqual(["2028-02-01T00:00:00.000Z", "2028-03-01T00:00:00.000Z"]);
        });

        it("gives the same keys as the months do", () => {
            const [before] = neighbourChunksOf(monthChunksOf(range(day(2026, 11, 10), day(2026, 11, 17))));
            const [october] = monthChunksOf(range(day(2026, 10, 10), day(2026, 10, 17)));
            expect(before.key).toBe(october.key);
        });

        it("gives nothing without chunks", () => {
            expect(neighbourChunksOf([])).toEqual([]);
        });
    });

    describe("halveChunk", () => {
        it.each([
            [31, 15, 16],
            [30, 15, 15],
            [29, 14, 15],
            [28, 14, 14],
            [15, 7, 8],
            [8, 4, 4],
            [7, 3, 4],
            [3, 1, 2],
            [2, 1, 1],
        ])("cuts %i days at a UTC day border into %i and %i days", (days, first, second) => {
            const chunk = chunkOfDays(day(2026, 3, 1), days);
            const halves = halveChunk(chunk);
            expect(halves).toBeDefined();
            const [left, right] = halves as [IWindowChunk, IWindowChunk];
            expect(daysOf(left)).toBe(first);
            expect(daysOf(right)).toBe(second);
            expect(isUtcMidnight(left.end)).toBe(true);
            expectNoGapNoOverlap([left, right], chunk);
        });

        it.each([
            ["January 2027", day(2027, 1, 10), ["2027-01-01", "2027-01-16", "2027-02-01"]],
            ["November 2026", day(2026, 11, 10), ["2026-11-01", "2026-11-16", "2026-12-01"]],
            ["February 2028 (leap year)", day(2028, 2, 10), ["2028-02-01", "2028-02-15", "2028-03-01"]],
            ["February 2027", day(2027, 2, 10), ["2027-02-01", "2027-02-15", "2027-03-01"]],
        ])("cuts %s in the middle", (_name, inside, [start, cut, end]) => {
            const [left, right] = halveChunk(monthAround(inside)) as [IWindowChunk, IWindowChunk];
            expect([left.start, left.end, right.end].map((date) => date.toISOString().slice(0, 10))).toEqual([start, cut, end]);
            expect(right.start.getTime()).toBe(left.end.getTime());
        });

        it("does not cut a chunk of one day or less", () => {
            expect(halveChunk(chunkOfDays(day(2026, 3, 1), 1))).toBeUndefined();
            const half = { ...chunkOfDays(day(2026, 3, 1), 1), end: new Date(day(2026, 3, 1).getTime() + DAY_MS / 2) };
            expect(halveChunk(half)).toBeUndefined();
        });

        it("cuts a chunk that does not start at midnight at the first UTC midnight inside it", () => {
            // 18 hours over a midnight. The middle lies in the first day, so the cut moves to the midnight.
            const overMidnight = { start: new Date("2026-03-01T12:00:00.000Z"), end: new Date("2026-03-02T06:00:00.000Z"), key: "test" };
            const halves = halveChunk(overMidnight);
            expect(halves?.map(isoOf)).toEqual([
                ["2026-03-01T12:00:00.000Z", "2026-03-02T00:00:00.000Z"],
                ["2026-03-02T00:00:00.000Z", "2026-03-02T06:00:00.000Z"],
            ]);
            // 18 hours inside one UTC day have no midnight to cut at.
            const insideOneDay = { start: new Date("2026-03-01T03:00:00.000Z"), end: new Date("2026-03-01T21:00:00.000Z"), key: "test" };
            expect(halveChunk(insideOneDay)).toBeUndefined();
        });

        it.each<[string, number, Date]>([
            ["January 2027", 31, day(2027, 1, 10)],
            ["November 2026", 30, day(2026, 11, 10)],
            ["February 2028", 29, day(2028, 2, 10)],
            ["February 2027", 28, day(2027, 2, 10)],
        ])("halves %s down to %i single days without a gap", (_name, days, inside) => {
            const month = monthAround(inside);
            const leaves = halveDownToDays(month);
            expect(leaves).toHaveLength(days);
            expect(leaves.every((leaf) => daysOf(leaf) === 1 && isUtcMidnight(leaf.start))).toBe(true);
            expectNoGapNoOverlap(leaves, month);
            expect(new Set(leaves.map((leaf) => leaf.key)).size).toBe(days);
        });

        it("gives the same keys for the same halves", () => {
            const month = monthAround(day(2026, 11, 10));
            const first = halveChunk(month) as [IWindowChunk, IWindowChunk];
            const second = halveChunk(month) as [IWindowChunk, IWindowChunk];
            expect(first.map((chunk) => chunk.key)).toEqual(second.map((chunk) => chunk.key));
            expect(first[0].key).not.toBe(month.key);
            expect(first[0].key).not.toBe(first[1].key);
        });
    });

    describe("leafChunksOf", () => {
        // Built in each test, so the months come from the zone of this block.
        const novemberAndDecember = () => monthChunksOf(range(day(2026, 11, 10), day(2026, 12, 10)));

        it("keeps the chunks when nothing is split", () => {
            const months = novemberAndDecember();
            const [november, december] = months;
            expect(leafChunksOf(months, new Set()).map((chunk) => chunk.key)).toEqual([november.key, december.key]);
        });

        it("puts the halves in place of a split chunk", () => {
            const months = novemberAndDecember();
            const [november, december] = months;
            const [left, right] = halveChunk(november) as [IWindowChunk, IWindowChunk];
            expect(leafChunksOf(months, new Set([november.key])).map((chunk) => chunk.key)).toEqual([left.key, right.key, december.key]);
        });

        it("splits the halves again when their keys are split, too", () => {
            const months = novemberAndDecember();
            const [november, december] = months;
            const [left, right] = halveChunk(november) as [IWindowChunk, IWindowChunk];
            const [leftLeft, leftRight] = halveChunk(left) as [IWindowChunk, IWindowChunk];
            const leaves = leafChunksOf(months, new Set([november.key, left.key]));
            expect(leaves.map((chunk) => chunk.key)).toEqual([leftLeft.key, leftRight.key, right.key, december.key]);
            expectNoGapNoOverlap(leaves, range(november.start, december.end));
        });

        it("keeps a chunk of one day even when its key is split", () => {
            const [november] = novemberAndDecember();
            const oneDay = halveDownToDays(november)[0];
            expect(leafChunksOf([oneDay], new Set([oneDay.key])).map((chunk) => chunk.key)).toEqual([oneDay.key]);
        });

        it("ignores split keys of other chunks", () => {
            const months = novemberAndDecember();
            const [november, december] = months;
            const [october] = monthChunksOf(range(day(2026, 10, 1), day(2026, 10, 2)));
            expect(leafChunksOf(months, new Set([october.key])).map((chunk) => chunk.key)).toEqual([november.key, december.key]);
        });
    });

    describe("loadRangeOf", () => {
        it("makes a month one day wider on both sides", () => {
            expect(isoOf(loadRangeOf(monthAround(day(2026, 11, 10))))).toEqual(["2026-10-31T00:00:00.000Z", "2026-12-02T00:00:00.000Z"]);
        });

        it("goes over a year border", () => {
            expect(isoOf(loadRangeOf(monthAround(day(2027, 1, 10))))).toEqual(["2026-12-31T00:00:00.000Z", "2027-02-02T00:00:00.000Z"]);
        });

        it("makes a half one day wider only at the month border, not at the cut", () => {
            const [left, right] = halveChunk(monthAround(day(2026, 11, 10))) as [IWindowChunk, IWindowChunk];
            expect(daysText(loadRangeOf(left))).toBe("2026-10-31..2026-11-16");
            expect(daysText(loadRangeOf(right))).toBe("2026-11-16..2026-12-02");
        });

        it("asks for a day inside a month only, and adds the next month's day only at a border", () => {
            const days = halveDownToDays(monthAround(day(2026, 11, 10)));
            const byStart = (date: number) => days.find((leaf) => leaf.start.getUTCDate() === date) as IWindowChunk;
            expect(daysText(loadRangeOf(byStart(12)))).toBe("2026-11-12..2026-11-13");
            expect(daysText(loadRangeOf(byStart(1)))).toBe("2026-10-31..2026-11-02");
            expect(daysText(loadRangeOf(byStart(30)))).toBe("2026-11-30..2026-12-02");
        });

        it.each([
            ["January 2027", day(2027, 1, 10)],
            ["November 2026", day(2026, 11, 10)],
            ["February 2028", day(2028, 2, 10)],
        ])("gives the single days of %s load ranges that add up to the load range of the month", (_name, inside) => {
            const month = monthAround(inside);
            const loadRanges = halveDownToDays(month).map(loadRangeOf);
            expectNoGapNoOverlap(loadRanges, loadRangeOf(month));
        });

        it("does not change the chunk", () => {
            const november = monthAround(day(2026, 11, 10));
            loadRangeOf(november);
            expect(isoOf(november)).toEqual(["2026-11-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
        });
    });

    describe("mergeChunkRecords", () => {
        const record = (hid: string, title: string): IValues => ({ _hid: hid, title });

        it("gives every record once, in the order first seen", () => {
            const merged = mergeChunkRecords([
                [record("Content__a__b.1", "first"), record("Content__a__b.2", "long entry")],
                [record("Content__a__b.2", "long entry again"), record("Content__a__b.3", "third")],
                undefined,
                [record("Content__a__b.1", "first again")],
            ]);
            expect(merged.map((item) => [item._hid, item.title])).toEqual([
                ["Content__a__b.1", "first"],
                ["Content__a__b.2", "long entry"],
                ["Content__a__b.3", "third"],
            ]);
        });

        it("knows a record again when its hid comes as an object", () => {
            const merged = mergeChunkRecords([
                [{ _hid: { _hid: "Content__a__b.1" }, title: "first" }],
                [{ _hid: { _hid: "Content__a__b.1" }, title: "again" }, record("Content__a__b.1", "again as text")],
            ]);
            expect(merged.map((item) => item.title)).toEqual(["first"]);
        });

        it("gives an empty list for no lists", () => {
            expect(mergeChunkRecords([])).toEqual([]);
            expect(mergeChunkRecords([undefined, []])).toEqual([]);
        });

        it("keeps every record without a hid, because it can not know it again", () => {
            const merged = mergeChunkRecords<IValues>([
                [{ _hid: "", title: "a" }, record("Content__a__b.1", "first"), { _hid: { _hid: "" }, title: "b" }],
                [{ _hid: "", title: "c" }, { _hid: { _hid: "" }, title: "d" }, record("Content__a__b.1", "first again")],
            ]);
            expect(merged.map((item) => item.title)).toEqual(["a", "first", "b", "c", "d"]);
        });
    });
});
