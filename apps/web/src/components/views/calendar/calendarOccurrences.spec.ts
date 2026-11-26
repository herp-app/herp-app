import type { IValues } from "herp-types";
import { describe, expect, it } from "vitest";
import type { IWindowRange } from "../window/windowChunks";
import { occurrencesOf } from "./calendarOccurrences";
import type { ICalendarFieldsTime, ICalendarOccurrence, ICalendarRangeTime } from "./calendarTypes";

/**
 * @file Unit tests of the occurrences of a calendar. A dateRange record keeps the moments of its
 * own zone and gets local texts in the display zone. A record with single date fields gets its end
 * from the end field or from the default duration. All day uses the local day in the display zone
 * (decision 5b), a dateOnly end is the last day (decision 5a). An all-day end at the start of a day
 * is found by the moment, also in a zone that skips midnight (Santiago). The display zone is always a
 * parameter, so the results are the same in every zone of the process (TZ=America/Los_Angeles,
 * TZ=Pacific/Auckland).
 */

const BERLIN = "Europe/Berlin";
const AUCKLAND = "Pacific/Auckland";

/** The week 2026-11-23 (Monday) to 2026-11-30 in Berlin. */
const WEEK: IWindowRange = { start: new Date("2026-11-22T23:00:00.000Z"), end: new Date("2026-11-29T23:00:00.000Z") };

/** A wide window, so only the day math is tested. */
const WIDE: IWindowRange = { start: new Date("2026-11-01T00:00:00.000Z"), end: new Date("2026-12-31T00:00:00.000Z") };

const range: ICalendarRangeTime = { kind: "range", key: "when" };

function fields(extra: Partial<ICalendarFieldsTime> = {}): ICalendarFieldsTime {
    return { kind: "fields", startKey: "start", startType: "date", endKey: "end", endType: "date", defaultDuration: 60, ...extra };
}

function record(hid: string, values: Record<string, unknown>): IValues {
    return { _hid: hid, ...values };
}

/** The parts of an occurrence a test compares, with moments as ISO text. */
function view(occurrence: ICalendarOccurrence) {
    return {
        id: occurrence.id,
        start: occurrence.start.toISOString(),
        end: occurrence.end.toISOString(),
        startLocal: occurrence.startLocal,
        endLocal: occurrence.endLocal,
        allDay: occurrence.allDay,
        timeZone: occurrence.timeZone,
        background: occurrence.background,
    };
}

describe("occurrencesOf with a dateRange field", () => {
    it("shows a Tokyo entry at its Berlin time and keeps its own zone", () => {
        const rec = record("Task.1", { when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "Asia/Tokyo" } });
        const result = occurrencesOf([rec], range, WEEK, BERLIN);
        expect(result.map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-24T01:00:00.000Z",
            end: "2026-11-24T02:00:00.000Z",
            startLocal: "2026-11-24T02:00",
            endLocal: "2026-11-24T03:00",
            allDay: false,
            timeZone: "Asia/Tokyo",
            background: false,
        }]);
        expect(result[0].hid).toBe("Task.1");
        expect(result[0].record).toBe(rec);
    });

    it("sets no own zone when the entry is in the display zone", () => {
        const rec = record("Task.1", { when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: BERLIN } });
        const [occurrence] = occurrencesOf([rec], range, WEEK, BERLIN);
        expect(occurrence.timeZone).toBeUndefined();
        expect(occurrence.startLocal).toBe("2026-11-24T10:00");
    });

    it("keeps the days of an all-day entry", () => {
        const rec = record("Task.1", { when: { startLocal: "2026-11-24", endLocal: "2026-11-26", allDay: true } });
        expect(occurrencesOf([rec], range, WEEK, BERLIN).map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-25T23:00:00.000Z",
            startLocal: "2026-11-24",
            endLocal: "2026-11-26",
            allDay: true,
            timeZone: undefined,
            background: false,
        }]);
    });

    it("skips a record whose value is empty, no object or not valid", () => {
        const records = [
            record("Task.1", {}),
            record("Task.2", { when: "2026-11-24" }),
            record("Task.3", { when: { endLocal: "2026-11-24T11:00" } }),
            record("Task.4", { when: { startLocal: "2026-11-24T12:00", endLocal: "2026-11-24T11:00", timeZone: BERLIN } }),
        ];
        expect(occurrencesOf(records, range, WEEK, BERLIN)).toEqual([]);
    });

    it("leaves out an entry outside the window", () => {
        const rec = record("Task.1", { when: { startLocal: "2026-12-24T10:00", endLocal: "2026-12-24T11:00", timeZone: BERLIN } });
        expect(occurrencesOf([rec], range, WEEK, BERLIN)).toEqual([]);
    });
});

describe("occurrencesOf with a date start", () => {
    it("takes the end field and gives local times in the display zone", () => {
        const rec = record("Task.1", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z" });
        expect(occurrencesOf([rec], fields(), WEEK, BERLIN).map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T09:30:00.000Z",
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:30",
            allDay: false,
            timeZone: undefined,
            background: false,
        }]);
    });

    it("reads a Date as well as ISO text", () => {
        const rec = record("Task.1", { start: new Date("2026-11-24T08:00:00.000Z"), end: new Date("2026-11-24T09:00:00.000Z") });
        const [occurrence] = occurrencesOf([rec], fields(), WEEK, BERLIN);
        expect(occurrence.startLocal).toBe("2026-11-24T09:00");
        expect(occurrence.endLocal).toBe("2026-11-24T10:00");
    });

    it("uses the default duration without an end field", () => {
        const rec = record("Task.1", { start: "2026-11-24T08:00:00.000Z" });
        const time = fields({ endKey: undefined, endType: undefined, defaultDuration: 45 });
        const [occurrence] = occurrencesOf([rec], time, WEEK, BERLIN);
        expect(occurrence.end.toISOString()).toBe("2026-11-24T08:45:00.000Z");
        expect(occurrence.endLocal).toBe("2026-11-24T09:45");
    });

    it("uses the default duration when the end is empty or before the start", () => {
        const records = [
            record("Task.1", { start: "2026-11-24T08:00:00.000Z", end: null }),
            record("Task.2", { start: "2026-11-25T08:00:00.000Z", end: "" }),
            record("Task.3", { start: "2026-11-26T08:00:00.000Z", end: "2026-11-26T07:00:00.000Z" }),
        ];
        const time = fields({ endOptional: true, defaultDuration: 30 });
        expect(occurrencesOf(records, time, WEEK, BERLIN).map((o) => o.endLocal)).toEqual([
            "2026-11-24T09:30",
            "2026-11-25T09:30",
            "2026-11-26T09:30",
        ]);
    });

    it("keeps an end that is the same as the start", () => {
        const rec = record("Task.1", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T08:00:00.000Z" });
        const [occurrence] = occurrencesOf([rec], fields(), WEEK, BERLIN);
        expect(occurrence.endLocal).toBe("2026-11-24T09:00");
        expect(occurrence.end.getTime()).toBe(occurrence.start.getTime());
    });

    it("takes the day after the last day of a dateOnly end", () => {
        const rec = record("Task.1", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-25" });
        const [occurrence] = occurrencesOf([rec], fields({ endType: "dateOnly" }), WEEK, BERLIN);
        expect(occurrence.allDay).toBe(false);
        expect(occurrence.endLocal).toBe("2026-11-26T00:00");
        expect(occurrence.end.toISOString()).toBe("2026-11-25T23:00:00.000Z");
    });

    it("shows a Berlin moment as a local time in Auckland", () => {
        const rec = record("Task.1", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:00:00.000Z" });
        const [occurrence] = occurrencesOf([rec], fields(), WIDE, AUCKLAND);
        expect(occurrence.startLocal).toBe("2026-11-24T21:00");
        expect(occurrence.endLocal).toBe("2026-11-24T22:00");
    });
});

describe("occurrencesOf with a date start marked all day", () => {
    const time = fields({ allDayKey: "allDay", endOptional: true });

    it("puts the entry on its day in the Berlin display zone", () => {
        const rec = record("Task.1", { start: "2026-11-24T12:00:00.000Z", allDay: true });
        expect(occurrencesOf([rec], time, WIDE, BERLIN).map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-24T23:00:00.000Z",
            startLocal: "2026-11-24",
            endLocal: "2026-11-25",
            allDay: true,
            timeZone: undefined,
            background: false,
        }]);
    });

    it("puts the same entry on the next day in the Auckland display zone (decision 5b)", () => {
        const rec = record("Task.1", { start: "2026-11-24T12:00:00.000Z", allDay: true });
        expect(occurrencesOf([rec], time, WIDE, AUCKLAND).map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-24T11:00:00.000Z",
            end: "2026-11-25T11:00:00.000Z",
            startLocal: "2026-11-25",
            endLocal: "2026-11-26",
            allDay: true,
            timeZone: undefined,
            background: false,
        }]);
    });

    it("ends on the day of an end at the start of a day, else on the day after the end", () => {
        const records = [
            record("Task.1", { start: "2026-11-23T23:00:00.000Z", end: "2026-11-25T23:00:00.000Z", allDay: true }),
            record("Task.2", { start: "2026-11-23T23:00:00.000Z", end: "2026-11-26T08:00:00.000Z", allDay: true }),
        ];
        const result = occurrencesOf(records, time, WIDE, BERLIN);
        expect(result.map((o) => [o.id, o.startLocal, o.endLocal])).toEqual([
            ["Task.2", "2026-11-24", "2026-11-27"],
            ["Task.1", "2026-11-24", "2026-11-26"],
        ]);
        expect(result[1].end.toISOString()).toBe("2026-11-25T23:00:00.000Z");
    });

    it("ends on the day of an end at the start of a day that skips midnight (Santiago)", () => {
        // 2026-09-06 in Santiago starts at 01:00 (2026-09-06T04:00Z), the clock jumps over midnight
        const santiago = "America/Santiago";
        const window: IWindowRange = { start: new Date("2026-09-01T00:00:00.000Z"), end: new Date("2026-09-10T00:00:00.000Z") };
        const rec = record("Task.1", { start: "2026-09-05T04:00:00.000Z", end: "2026-09-06T04:00:00.000Z", allDay: true });
        const [occurrence] = occurrencesOf([rec], time, window, santiago);
        expect([occurrence.startLocal, occurrence.endLocal]).toEqual(["2026-09-05", "2026-09-06"]);
        expect(occurrence.end.toISOString()).toBe("2026-09-06T04:00:00.000Z");
    });

    it("gives at least one day to an entry at local midnight without length", () => {
        const rec = record("Task.1", { start: "2026-11-23T23:00:00.000Z", end: "2026-11-23T23:00:00.000Z", allDay: true });
        const [occurrence] = occurrencesOf([rec], time, WIDE, BERLIN);
        expect([occurrence.startLocal, occurrence.endLocal]).toEqual(["2026-11-24", "2026-11-25"]);
    });

    it("keeps an entry timed when the flag is not true", () => {
        const rec = record("Task.1", { start: "2026-11-24T12:00:00.000Z", allDay: false });
        const [occurrence] = occurrencesOf([rec], time, WIDE, BERLIN);
        expect(occurrence.allDay).toBe(false);
        expect(occurrence.startLocal).toBe("2026-11-24T13:00");
    });
});

describe("occurrencesOf with a dateOnly start", () => {
    const time = fields({ startType: "dateOnly", endType: "dateOnly" });

    it("takes a dateOnly end as the last day, inclusive (decision 5a)", () => {
        const rec = record("Task.1", { start: "2026-11-24", end: "2026-11-26" });
        expect(occurrencesOf([rec], time, WEEK, BERLIN).map(view)).toEqual([{
            id: "Task.1",
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-26T23:00:00.000Z",
            startLocal: "2026-11-24",
            endLocal: "2026-11-27",
            allDay: true,
            timeZone: undefined,
            background: false,
        }]);
    });

    it("keeps the same days in Auckland, only the moments move", () => {
        const rec = record("Task.1", { start: "2026-11-24", end: "2026-11-26" });
        const [occurrence] = occurrencesOf([rec], time, WIDE, AUCKLAND);
        expect([occurrence.startLocal, occurrence.endLocal]).toEqual(["2026-11-24", "2026-11-27"]);
        expect(occurrence.start.toISOString()).toBe("2026-11-23T11:00:00.000Z");
    });

    it("gives one day without an end or with an end before the start", () => {
        const records = [
            record("Task.1", { start: "2026-11-24" }),
            record("Task.2", { start: "2026-11-25", end: "2026-11-23" }),
        ];
        expect(occurrencesOf(records, time, WEEK, BERLIN).map((o) => [o.startLocal, o.endLocal])).toEqual([
            ["2026-11-24", "2026-11-25"],
            ["2026-11-25", "2026-11-26"],
        ]);
    });

    it("gives one day when there is no end field, whatever the default duration", () => {
        const rec = record("Task.1", { start: "2026-11-24" });
        const [occurrence] = occurrencesOf([rec], fields({ startType: "dateOnly", endKey: undefined, endType: undefined, defaultDuration: 3000 }), WEEK, BERLIN);
        expect([occurrence.startLocal, occurrence.endLocal]).toEqual(["2026-11-24", "2026-11-25"]);
    });

    it("reads a stored day with a time behind it", () => {
        const rec = record("Task.1", { start: "2026-11-24T00:00:00.000Z" });
        const [occurrence] = occurrencesOf([rec], time, WEEK, BERLIN);
        expect(occurrence.startLocal).toBe("2026-11-24");
    });

    it("takes the local day of a date end in the display zone as the last day", () => {
        const rec = record("Task.1", { start: "2026-11-24", end: "2026-11-25T22:30:00.000Z" });
        const mixed = fields({ startType: "dateOnly", endType: "date" });
        expect(occurrencesOf([rec], mixed, WIDE, BERLIN)[0].endLocal).toBe("2026-11-26");
        expect(occurrencesOf([rec], mixed, WIDE, AUCKLAND)[0].endLocal).toBe("2026-11-27");
    });
});

describe("occurrencesOf for all records", () => {
    it("skips a record with an empty or unreadable start without an error", () => {
        const records = [
            record("Task.1", {}),
            record("Task.2", { start: "" }),
            record("Task.3", { start: null }),
            record("Task.4", { start: "not a date" }),
            record("Task.5", { start: "2026-11-24T09:00" }),
            record("Task.6", { start: 42 }),
            record("Task.7", { start: new Date(Number.NaN) }),
        ];
        expect(occurrencesOf(records, fields(), WEEK, BERLIN)).toEqual([]);
        const dayRecords = [record("Task.8", { start: "2026-02-30" }), record("Task.9", { start: "24.11.2026" })];
        expect(occurrencesOf(dayRecords, fields({ startType: "dateOnly", endType: "dateOnly" }), WEEK, BERLIN)).toEqual([]);
    });

    it("keeps only records that overlap the window", () => {
        const records = [
            record("Task.before", { start: "2026-11-22T22:00:00.000Z", end: "2026-11-22T23:00:00.000Z" }),
            record("Task.edge", { start: "2026-11-22T22:30:00.000Z", end: "2026-11-22T23:30:00.000Z" }),
            record("Task.after", { start: "2026-11-29T23:00:00.000Z", end: "2026-11-30T00:00:00.000Z" }),
            record("Task.zeroStart", { start: "2026-11-22T23:00:00.000Z", end: "2026-11-22T23:00:00.000Z" }),
            record("Task.zeroEnd", { start: "2026-11-29T23:00:00.000Z", end: "2026-11-29T23:00:00.000Z" }),
        ];
        expect(occurrencesOf(records, fields(), WEEK, BERLIN).map((o) => o.id)).toEqual(["Task.edge", "Task.zeroStart"]);
    });

    it("sorts by start, and the longer entry first on the same start", () => {
        const records = [
            record("Task.late", { start: "2026-11-24T10:00:00.000Z", end: "2026-11-24T11:00:00.000Z" }),
            record("Task.short", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T08:30:00.000Z" }),
            record("Task.long", { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T10:00:00.000Z" }),
        ];
        expect(occurrencesOf(records, fields(), WEEK, BERLIN).map((o) => o.id)).toEqual(["Task.long", "Task.short", "Task.late"]);
    });

    it("reads the hid of a populated _hid", () => {
        const rec: IValues = { _hid: { _hid: "Task.1" }, start: "2026-11-24T08:00:00.000Z" };
        const [occurrence] = occurrencesOf([rec], fields(), WEEK, BERLIN);
        expect([occurrence.id, occurrence.hid]).toEqual(["Task.1", "Task.1"]);
    });

    it("throws on a bad display zone or window, so it never looks like an empty calendar", () => {
        const records = [record("Task.1", { start: "2026-11-24T08:00:00.000Z" })];
        expect(() => occurrencesOf(records, fields(), WEEK, "Mars/Olympus")).toThrow(RangeError);
        expect(() => occurrencesOf(records, fields(), { start: new Date(Number.NaN), end: WEEK.end }, BERLIN)).toThrow(RangeError);
    });

    it("leaves out a record without a hid", () => {
        const rec: IValues = { _hid: "", start: "2026-11-24T08:00:00.000Z" };
        expect(occurrencesOf([rec], fields(), WEEK, BERLIN)).toEqual([]);
    });

    it("marks the records of the background filter", () => {
        const records = [
            record("Task.1", { start: "2026-11-24T08:00:00.000Z" }),
            record("Task.2", { start: "2026-11-24T09:00:00.000Z" }),
        ];
        const result = occurrencesOf(records, fields(), WEEK, BERLIN, new Set(["Task.2"]));
        expect(result.map((o) => [o.id, o.background])).toEqual([["Task.1", false], ["Task.2", true]]);
    });
});
