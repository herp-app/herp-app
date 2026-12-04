import type { IFilter } from "herp-types";
import { describe, expect, it } from "vitest";
import { halveChunk, loadRangeOf, monthChunksOf, type IWindowRange } from "../window/windowChunks";
import type { ICalendarFieldsTime, ICalendarTime } from "./calendarTypes";
import { calendarWindowOf, type ICalendarQueryWindow } from "./calendarQuery";

/**
 * @file Unit tests of the calendar query. The window covers the shown days in the display zone. A
 * load range of a chunk becomes one condition under `$and`, so it never widens an `$or` of the view.
 * A dateRange field filters by its start and its series end. Single fields filter by start and end,
 * an empty end only when the end is optional. A long default duration looks further back for a date
 * start, never for a dateOnly start (always one day). An end of another type than the start looks one
 * day further back, so a halved month keeps the entry in far-west and far-east zones. A small copy of
 * the api compare checks that such entries are found. A dateOnly field always gets plain day texts,
 * never an ISO text. The display zone is a parameter, so
 * test:tz runs this spec also in America/Los_Angeles and Pacific/Auckland with the same results.
 */

const utc = (text: string) => new Date(text);

const rangeTime: ICalendarTime = { kind: "range", key: "when" };

function fieldsTime(time: Partial<ICalendarFieldsTime> = {}): ICalendarFieldsTime {
    return { kind: "fields", startKey: "begin", startType: "date", defaultDuration: 60, ...time };
}

/** The November chunk of a window, as the api gets it: one day more on both sides. */
const novemberRange: IWindowRange = loadRangeOf(monthChunksOf({ start: utc("2026-11-10T00:00:00Z"), end: utc("2026-11-20T00:00:00Z") })[0]);

/** A range that does not lie on midnight. */
const oddRange: IWindowRange = { start: utc("2026-11-23T05:00:00Z"), end: utc("2026-11-24T05:00:00Z") };

/** The one condition under `$and`. */
function conditionOf(filter: IFilter): Record<string, unknown> {
    expect(filter._hid).toBe("");
    expect(Object.keys(filter.fields)).toEqual(["$and"]);
    const branches = filter.fields.$and as unknown as Array<Record<string, unknown>>;
    expect(branches).toHaveLength(1);
    return branches[0];
}

/** Every text value in a condition, deep. */
function textsOf(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (Array.isArray(value)) return value.flatMap(textsOf);
    if (value && typeof value === "object") return Object.values(value).flatMap(textsOf);
    return [];
}

const ISO_TEXT = /T\d{2}:\d{2}/;

/** A stored record as the api sees it: flat paths to texts, a missing path is an empty field. */
type IStored = Record<string, string>;

/** A small copy of how the api compares texts, enough for the operators of the calendar query. */
function matches(condition: Record<string, unknown>, stored: IStored): boolean {
    return Object.entries(condition).every(([key, test]) => {
        if (key === "$or") return (test as Array<Record<string, unknown>>).some((branch) => matches(branch, stored));
        const value: string | undefined = stored[key];
        return Object.entries(test as Record<string, unknown>).every(([operator, bound]) => {
            if (operator === "$exists") return (value !== undefined) === bound;
            if (value === undefined || typeof bound !== "string") return false;
            if (operator === "$lt") return value < bound;
            if (operator === "$gt") return value > bound;
            if (operator === "$gte") return value >= bound;
            throw new Error(`unknown operator ${operator}`);
        });
    });
}

/** The two halves of November, as the api gets them: no extra day at the cut. */
function novemberHalves(): Array<IWindowRange> {
    const november = monthChunksOf({ start: utc("2026-11-10T00:00:00Z"), end: utc("2026-11-20T00:00:00Z") })[0];
    const halves = halveChunk(november);
    if (!halves) throw new Error("November must be cut in two halves");
    return halves.map(loadRangeOf);
}

/** True when one of the November halves finds the stored record. */
function foundInHalves(time: ICalendarTime, zone: string, stored: IStored): boolean {
    const { rangeFilter } = calendarWindowOf(time, "2026-11-16", "2026-11-23", zone);
    return novemberHalves().some((half) => matches(conditionOf(rangeFilter(half)), stored));
}

describe("calendarWindowOf, the window", () => {
    it("covers the shown days in Berlin", () => {
        const { window }: ICalendarQueryWindow = calendarWindowOf(rangeTime, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(window.start.toISOString()).toBe("2026-11-22T23:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-11-29T23:00:00.000Z");
    });

    it("covers the shown days in Auckland", () => {
        const { window } = calendarWindowOf(rangeTime, "2026-11-23", "2026-11-30", "Pacific/Auckland");
        expect(window.start.toISOString()).toBe("2026-11-22T11:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-11-29T11:00:00.000Z");
    });

    it("covers the shown days in Los Angeles", () => {
        const { window } = calendarWindowOf(rangeTime, "2026-11-23", "2026-11-30", "America/Los_Angeles");
        expect(window.start.toISOString()).toBe("2026-11-23T08:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-11-30T08:00:00.000Z");
    });

    it("follows the change of the clock inside the window", () => {
        const { window } = calendarWindowOf(rangeTime, "2026-10-19", "2026-10-26", "Europe/Berlin");
        expect(window.start.toISOString()).toBe("2026-10-18T22:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-10-25T23:00:00.000Z");
    });

    it("uses the display zone for dateOnly fields too", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "dateOnly" });
        const { window } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Pacific/Auckland");
        expect(window.start.toISOString()).toBe("2026-11-22T11:00:00.000Z");
        expect(window.end.toISOString()).toBe("2026-11-29T11:00:00.000Z");
    });

    it("gives the same filter in every display zone", () => {
        const time = fieldsTime({ endKey: "finish", endType: "date", endOptional: true });
        const filters = ["Europe/Berlin", "Pacific/Auckland", "America/Los_Angeles"]
            .map((zone) => calendarWindowOf(time, "2026-11-23", "2026-11-30", zone).rangeFilter(novemberRange));
        expect(filters[1]).toEqual(filters[0]);
        expect(filters[2]).toEqual(filters[0]);
    });
});

describe("calendarWindowOf with a dateRange field", () => {
    const { rangeFilter } = calendarWindowOf(rangeTime, "2026-11-23", "2026-11-30", "Europe/Berlin");

    it("filters a month chunk by start and series end, with one day more at the month borders", () => {
        expect(novemberRange.start.toISOString()).toBe("2026-10-31T00:00:00.000Z");
        expect(novemberRange.end.toISOString()).toBe("2026-12-02T00:00:00.000Z");
        expect(rangeFilter(novemberRange)).toEqual({ _hid: "", fields: { $and: [{
            "when.start": { $lt: "2026-12-02T00:00:00.000Z" },
            "when.seriesEnd": { $gte: "2026-10-31T00:00:00.000Z" },
        }] } });
    });

    it("filters a half of a month without an extra day at the cut", () => {
        const november = monthChunksOf({ start: utc("2026-11-10T00:00:00Z"), end: utc("2026-11-20T00:00:00Z") })[0];
        const halves = halveChunk(november);
        if (!halves) throw new Error("November must be cut in two halves");
        const second = loadRangeOf(halves[1]);
        expect(conditionOf(rangeFilter(second))).toEqual({
            "when.start": { $lt: "2026-12-02T00:00:00.000Z" },
            "when.seriesEnd": { $gte: "2026-11-16T00:00:00.000Z" },
        });
    });

    it("finds an entry without length that lies exactly on the cut of two halves", () => {
        const stored = { "when.start": "2026-11-16T00:00:00.000Z", "when.seriesEnd": "2026-11-16T00:00:00.000Z" };
        expect(novemberHalves()[1].start.toISOString()).toBe("2026-11-16T00:00:00.000Z");
        expect(foundInHalves(rangeTime, "Europe/Berlin", stored)).toBe(true);
    });

    it("has no $or, because the server always sets the series end", () => {
        expect(conditionOf(rangeFilter(oddRange))).not.toHaveProperty("$or");
    });
});

describe("calendarWindowOf with a date start and a date end", () => {
    it("filters by start before the range end and end at or after the range start", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ endKey: "finish", endType: "date" }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(rangeFilter(novemberRange)).toEqual({ _hid: "", fields: { $and: [{
            begin: { $lt: "2026-12-02T00:00:00.000Z" },
            finish: { $gte: "2026-10-31T00:00:00.000Z" },
        }] } });
    });

    it("asks for an empty end only when the end is optional", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ endKey: "finish", endType: "date" }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        const condition = conditionOf(rangeFilter(novemberRange));
        expect(condition).not.toHaveProperty("$or");
        expect(JSON.stringify(condition)).not.toContain("$exists");
    });

    it("keeps an entry with an empty end when the end is optional, looking back the default duration", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ endKey: "finish", endType: "date", endOptional: true }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(novemberRange))).toEqual({
            begin: { $lt: "2026-12-02T00:00:00.000Z" },
            $or: [
                { finish: { $gte: "2026-10-31T00:00:00.000Z" } },
                { finish: { $exists: false }, begin: { $gte: "2026-10-30T23:00:00.000Z" } },
            ],
        });
    });

    it("looks back two days for an empty end with a default duration of two days", () => {
        const time = fieldsTime({ endKey: "finish", endType: "date", endOptional: true, defaultDuration: 2 * 24 * 60 });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        const condition = conditionOf(rangeFilter(novemberRange));
        expect(condition.$or).toEqual([
            { finish: { $gte: "2026-10-31T00:00:00.000Z" } },
            { finish: { $exists: false }, begin: { $gte: "2026-10-29T00:00:00.000Z" } },
        ]);
    });
});

describe("calendarWindowOf with a date start and no end", () => {
    it("filters the start from the range start minus the default duration", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime(), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(rangeFilter(novemberRange)).toEqual({ _hid: "", fields: { $and: [{
            begin: { $gte: "2026-10-30T23:00:00.000Z", $lt: "2026-12-02T00:00:00.000Z" },
        }] } });
    });

    it("looks back two days with a default duration of two days", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ defaultDuration: 2880 }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange))).toEqual({
            begin: { $gte: "2026-11-21T05:00:00.000Z", $lt: "2026-11-24T05:00:00.000Z" },
        });
    });

    it("does not look forward with a broken default duration", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ defaultDuration: -30 }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange))).toEqual({
            begin: { $gte: "2026-11-23T05:00:00.000Z", $lt: "2026-11-24T05:00:00.000Z" },
        });
    });
});

describe("calendarWindowOf with a dateOnly start", () => {
    it("filters a dateOnly start and an inclusive dateOnly end by day texts", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "dateOnly" });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(rangeFilter(novemberRange)).toEqual({ _hid: "", fields: { $and: [{
            begin: { $lt: "2026-12-02" },
            finish: { $gte: "2026-10-31" },
        }] } });
    });

    it("widens a range that does not lie on midnight to whole days", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "dateOnly" });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange))).toEqual({
            begin: { $lt: "2026-11-25" },
            finish: { $gte: "2026-11-23" },
        });
    });

    it("keeps an empty optional end with day texts", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "dateOnly", endOptional: true });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(novemberRange))).toEqual({
            begin: { $lt: "2026-12-02" },
            $or: [
                { finish: { $gte: "2026-10-31" } },
                { finish: { $exists: false }, begin: { $gte: "2026-10-31" } },
            ],
        });
    });

    it("filters a dateOnly start without an end by a day range", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ startType: "dateOnly" }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(novemberRange))).toEqual({
            begin: { $gte: "2026-10-31", $lt: "2026-12-02" },
        });
    });

    it("does not look back for a long default duration, a dateOnly start is always one day", () => {
        const time = fieldsTime({ startType: "dateOnly", defaultDuration: 2880 });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(novemberRange))).toEqual({
            begin: { $gte: "2026-10-31", $lt: "2026-12-02" },
        });
    });

    it("does not look back for an empty optional end with a long default duration", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "dateOnly", endOptional: true, defaultDuration: 4000 });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange))).toEqual({
            begin: { $lt: "2026-11-25" },
            $or: [
                { finish: { $gte: "2026-11-23" } },
                { finish: { $exists: false }, begin: { $gte: "2026-11-23" } },
            ],
        });
    });

    it("treats a date end like a moment one day earlier and the dateOnly start like a day", () => {
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "date", endOptional: true });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(novemberRange))).toEqual({
            begin: { $lt: "2026-12-02" },
            $or: [
                { finish: { $gte: "2026-10-30T00:00:00.000Z" } },
                { finish: { $exists: false }, begin: { $gte: "2026-10-31" } },
            ],
        });
    });

    it("never sends an ISO text against a dateOnly field", () => {
        const variants: Array<Partial<ICalendarFieldsTime>> = [
            { startType: "dateOnly" },
            { startType: "dateOnly", endKey: "finish", endType: "dateOnly" },
            { startType: "dateOnly", endKey: "finish", endType: "dateOnly", endOptional: true, defaultDuration: 4000 },
            { startType: "dateOnly", endKey: "finish", endType: "date", endOptional: true },
            { startType: "date", endKey: "finish", endType: "dateOnly", endOptional: true },
        ];
        for (const variant of variants) {
            const time = fieldsTime(variant);
            for (const zone of ["Europe/Berlin", "Pacific/Auckland", "America/Los_Angeles"]) {
                const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", zone);
                for (const range of [novemberRange, oddRange]) {
                    const condition = conditionOf(rangeFilter(range));
                    const dateOnlyKeys = [
                        ...time.startType === "dateOnly" ? [time.startKey] : [],
                        ...time.endKey && time.endType === "dateOnly" ? [time.endKey] : [],
                    ];
                    const parts = [condition, ...(condition.$or as Array<Record<string, unknown>> | undefined ?? [])];
                    for (const part of parts) {
                        for (const key of dateOnlyKeys) {
                            for (const text of textsOf(part[key])) expect(text).not.toMatch(ISO_TEXT);
                        }
                    }
                }
            }
        }
    });
});

describe("calendarWindowOf with a date start and a dateOnly end", () => {
    it("compares the start as a moment and the end as an inclusive day, one day earlier", () => {
        const time = fieldsTime({ endKey: "finish", endType: "dateOnly" });
        const { rangeFilter } = calendarWindowOf(time, "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange))).toEqual({
            begin: { $lt: "2026-11-24T05:00:00.000Z" },
            finish: { $gte: "2026-11-22" },
        });
    });
});

describe("calendarWindowOf with a start and an end of different types in a halved month", () => {
    it("finds a Los Angeles entry with a date start after the cut and a dateOnly end before it", () => {
        // 2026-11-15 17:00 in Los Angeles, the last day 2026-11-15 ends at 2026-11-16T08:00Z
        const time = fieldsTime({ endKey: "finish", endType: "dateOnly" });
        const stored = { begin: "2026-11-16T01:00:00.000Z", finish: "2026-11-15" };
        expect(foundInHalves(time, "America/Los_Angeles", stored)).toBe(true);
    });

    it("finds an Auckland entry with a dateOnly start after the cut and a date end before it", () => {
        // the day 2026-11-16 in Auckland is 2026-11-15T11:00Z to 2026-11-16T11:00Z, the end lies in it
        const time = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "date" });
        const stored = { begin: "2026-11-16", finish: "2026-11-15T23:00:00.000Z" };
        expect(foundInHalves(time, "Pacific/Auckland", stored)).toBe(true);
    });

    it("finds the same entries with an optional end", () => {
        const westTime = fieldsTime({ endKey: "finish", endType: "dateOnly", endOptional: true });
        expect(foundInHalves(westTime, "America/Los_Angeles", { begin: "2026-11-16T01:00:00.000Z", finish: "2026-11-15" })).toBe(true);
        const eastTime = fieldsTime({ startType: "dateOnly", endKey: "finish", endType: "date", endOptional: true });
        expect(foundInHalves(eastTime, "Pacific/Auckland", { begin: "2026-11-16", finish: "2026-11-15T23:00:00.000Z" })).toBe(true);
    });

    it("keeps the bound of the end at the range start when both fields have the same type", () => {
        const { rangeFilter } = calendarWindowOf(fieldsTime({ endKey: "finish", endType: "date" }), "2026-11-23", "2026-11-30", "Europe/Berlin");
        expect(conditionOf(rangeFilter(oddRange)).finish).toEqual({ $gte: "2026-11-23T05:00:00.000Z" });
    });
});
