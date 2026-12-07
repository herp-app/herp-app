import type { IValues } from "herp-types";
import { canonicalTimeZone } from "herp-times";
import { describe, expect, it } from "vitest";
import type { IWindowRange } from "../window/windowChunks";
import { canResize, canSwitchAllDay, isNoChange, planCreate, planMove, planResize, type CalendarPatch, type CalendarTarget } from "./calendarDrop";
import { occurrencesOf } from "./calendarOccurrences";
import type { ICalendarFieldsTime, ICalendarOccurrence, ICalendarRangeTime, ICalendarTime } from "./calendarTypes";

/**
 * @file Unit tests of the calendar writes: move, resize and create. Each kind of time is covered (a
 * dateRange timed and all day, a dateRange in a foreign zone, single date fields with and without
 * an end, with an all-day field, a dateOnly start with and without a dateOnly end), each target
 * (slot, all-day band, month day), the shortest resize and the refused cases. The length of a new
 * or moved dateRange is wall clock time, also in the repeated hour of a fall-back day. Every zone a
 * write puts into a dateRange is the canonical spelling. isNoChange finds a drop that changes
 * nothing. The occurrences are built with occurrencesOf, so they look like the ones the view has.
 * All zones are parameters, so the results are the same in every zone of the process
 * (TZ=America/Los_Angeles, TZ=Pacific/Auckland).
 */

const BERLIN = "Europe/Berlin";
const TOKYO = "Asia/Tokyo";

const WIDE: IWindowRange = { start: new Date("2026-01-01T00:00:00.000Z"), end: new Date("2027-01-01T00:00:00.000Z") };

const range: ICalendarRangeTime = { kind: "range", key: "when" };

function fields(extra: Partial<ICalendarFieldsTime> = {}): ICalendarFieldsTime {
    return { kind: "fields", startKey: "start", startType: "date", endKey: "end", endType: "date", defaultDuration: 60, ...extra };
}

/** Date start without an end field. */
const dateOnlyStart = fields({ endKey: undefined, endType: undefined });
/** Date start and end with an all-day field. */
const withAllDay = fields({ allDayKey: "allDay", defaultDuration: 45 });
/** dateOnly start and dateOnly end. */
const days = fields({ startType: "dateOnly", endType: "dateOnly" });
/** dateOnly start without an end field. */
const dayStart = fields({ startType: "dateOnly", endKey: undefined, endType: undefined });

/** The one occurrence of a record in the display zone. */
function occurrenceOf(values: Record<string, unknown>, time: ICalendarTime, zone = BERLIN): ICalendarOccurrence {
    const record: IValues = { _hid: "Task.1", ...values };
    const [occurrence] = occurrencesOf([record], time, WIDE, zone);
    if (!occurrence) throw new Error("test record has no occurrence");
    return occurrence;
}

function slot(day: string, hour: number, minute = 0): CalendarTarget {
    return { kind: "slot", day, minute: hour * 60 + minute };
}

function move(time: ICalendarTime, values: Record<string, unknown>, target: CalendarTarget, zone = BERLIN, defaultDurationMinutes = 60) {
    return planMove({ time, occurrence: occurrenceOf(values, time, zone), target, displayZone: zone, defaultDurationMinutes });
}

function resize(time: ICalendarTime, values: Record<string, unknown>, target: CalendarTarget, zone = BERLIN, snapMinutes = 15) {
    return planResize({ time, occurrence: occurrenceOf(values, time, zone), target, displayZone: zone, snapMinutes });
}

const berlinMeeting = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: BERLIN } };
/** 10:00 to 11:00 in Tokyo, shown in Berlin as 02:00 to 03:00. */
const tokyoMeeting = { when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: TOKYO } };
/** Three days, 24 to 26 November. */
const holiday = { when: { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true } };

describe("canSwitchAllDay", () => {
    it("is true for a dateRange", () => {
        expect(canSwitchAllDay(range)).toBe(true);
    });

    it("is true for a date start with an all-day field", () => {
        expect(canSwitchAllDay(withAllDay)).toBe(true);
    });

    it("is false for date fields without an all-day field", () => {
        expect(canSwitchAllDay(fields())).toBe(false);
    });

    it("is false for a dateOnly start, it is always all day", () => {
        expect(canSwitchAllDay(fields({ startType: "dateOnly", allDayKey: "allDay" }))).toBe(false);
    });
});

describe("canResize", () => {
    it("is true for a dateRange and for fields with an end field", () => {
        expect(canResize(range)).toBe(true);
        expect(canResize(fields())).toBe(true);
        expect(canResize(days)).toBe(true);
    });

    it("is false without an end field", () => {
        expect(canResize(dateOnlyStart)).toBe(false);
        expect(canResize(dayStart)).toBe(false);
    });
});

describe("planMove with a timed dateRange", () => {
    it("moves to a slot and keeps the length and the zone", () => {
        expect(move(range, berlinMeeting, slot("2026-11-26", 14))).toEqual({
            when: { startLocal: "2026-11-26T14:00", endLocal: "2026-11-26T15:30", timeZone: BERLIN },
        });
    });

    it("keeps a length with seconds", () => {
        const values = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:45:30", timeZone: BERLIN } };
        expect(move(range, values, slot("2026-11-24", 10))).toEqual({
            when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T10:45:30", timeZone: BERLIN },
        });
    });

    it("writes the moment of the slot as local time in its own zone (Tokyo shown in Berlin)", () => {
        // 03:00 Berlin is 02:00 UTC is 11:00 Tokyo
        expect(move(range, tokyoMeeting, slot("2026-11-24", 3))).toEqual({
            when: { startLocal: "2026-11-24T11:00", endLocal: "2026-11-24T12:00", timeZone: TOKYO },
        });
    });

    it("keeps the wall clock length on the day the clock goes forward (Berlin 2026-03-29)", () => {
        const values = { when: { startLocal: "2026-03-28T01:00", endLocal: "2026-03-28T03:00", timeZone: BERLIN } };
        expect(move(range, values, slot("2026-03-29", 1))).toEqual({
            when: { startLocal: "2026-03-29T01:00", endLocal: "2026-03-29T03:00", timeZone: BERLIN },
        });
    });

    it("moves a start in the missing hour forward by the gap (Berlin 2026-03-29 02:30)", () => {
        const values = { when: { startLocal: "2026-03-28T01:00", endLocal: "2026-03-28T03:00", timeZone: BERLIN } };
        expect(move(range, values, slot("2026-03-29", 2, 30))).toEqual({
            when: { startLocal: "2026-03-29T03:30", endLocal: "2026-03-29T05:30", timeZone: BERLIN },
        });
    });

    it("keeps the wall clock length in the repeated hour of the fall-back day (Berlin 2026-10-25)", () => {
        expect(move(range, berlinMeeting, slot("2026-10-25", 2, 30))).toEqual({
            when: { startLocal: "2026-10-25T02:30", endLocal: "2026-10-25T04:00", timeZone: BERLIN },
        });
    });

    it("reads the minute 1440 as the next midnight", () => {
        expect(move(range, berlinMeeting, { kind: "slot", day: "2026-11-24", minute: 1440 })).toEqual({
            when: { startLocal: "2026-11-25T00:00", endLocal: "2026-11-25T01:30", timeZone: BERLIN },
        });
    });

    it("writes the display zone when the value has no zone", () => {
        const values = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" } };
        expect(move(range, values, slot("2026-11-25", 8))).toEqual({
            when: { startLocal: "2026-11-25T08:00", endLocal: "2026-11-25T09:00", timeZone: BERLIN },
        });
    });

    it("becomes all day for one day on the all-day band and drops the zone", () => {
        expect(move(range, tokyoMeeting, { kind: "allDay", day: "2026-11-27" })).toEqual({
            when: { startLocal: "2026-11-27", endLocal: "2026-11-28", allDay: true },
        });
    });

    it("shifts only the day on a month day and keeps its own clock time", () => {
        // 07:00 Tokyo on the 25th is 23:00 Berlin on the 24th, so the shown day is the 24th
        const values = { when: { startLocal: "2026-11-25T07:00", endLocal: "2026-11-25T08:00", timeZone: TOKYO } };
        expect(move(range, values, { kind: "monthDay", day: "2026-11-26" })).toEqual({
            when: { startLocal: "2026-11-27T07:00", endLocal: "2026-11-27T08:00", timeZone: TOKYO },
        });
    });
});

describe("canonical zones in a dateRange write", () => {
    it("writes the canonical spelling of the own zone on a move and a resize", () => {
        const values = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "Etc/UTC" } };
        expect(move(range, values, slot("2026-11-24", 11))).toEqual({
            when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T11:00", timeZone: "UTC" },
        });
        expect(move(range, values, { kind: "monthDay", day: "2026-11-25" })).toEqual({
            when: { startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:00", timeZone: "UTC" },
        });
        expect(resize(range, values, slot("2026-11-24", 12))).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T11:00", timeZone: "UTC" },
        });
    });

    it("writes the canonical spelling of the display zone on a create and on a move out of the all-day band", () => {
        expect(planCreate({ time: range, start: slot("2026-11-24", 9), displayZone: "utc" })).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "UTC" },
        });
        expect(move(range, holiday, slot("2026-11-25", 9), "Etc/UTC")).toEqual({
            when: { startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:00", timeZone: "UTC" },
        });
    });

    it("writes the zone in the spelling of this runtime (Asia/Kolkata)", () => {
        const values = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "Asia/Kolkata" } };
        const patch = move(range, values, { kind: "monthDay", day: "2026-11-25" });
        expect(patch).toEqual({
            when: { startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:00", timeZone: canonicalTimeZone("Asia/Kolkata") },
        });
    });
});

describe("planMove with an all-day dateRange", () => {
    it("shifts its days on the all-day band", () => {
        expect(move(range, holiday, { kind: "allDay", day: "2026-12-01" })).toEqual({
            when: { startLocal: "2026-12-01", endLocal: "2026-12-04", allDay: true },
        });
    });

    it("shifts its days on a month day", () => {
        expect(move(range, holiday, { kind: "monthDay", day: "2026-11-20" })).toEqual({
            when: { startLocal: "2026-11-20", endLocal: "2026-11-23", allDay: true },
        });
    });

    it("becomes timed in the display zone with the default length on a slot", () => {
        expect(move(range, holiday, slot("2026-11-25", 9), TOKYO, 90)).toEqual({
            when: { startLocal: "2026-11-25T09:00", endLocal: "2026-11-25T10:30", timeZone: TOKYO },
        });
    });
});

describe("planMove with date fields", () => {
    const meeting = { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z" };

    it("moves to a slot and keeps the length", () => {
        // 14:00 Berlin is 13:00 UTC
        expect(move(fields(), meeting, slot("2026-11-25", 14))).toEqual({
            start: "2026-11-25T13:00:00.000Z",
            end: "2026-11-25T14:30:00.000Z",
        });
    });

    it("keeps the moment length on the day the clock goes forward", () => {
        const values = { start: "2026-03-28T08:00:00.000Z", end: "2026-03-28T10:00:00.000Z" };
        // 01:00 Berlin is 00:00 UTC, two hours later is 04:00 Berlin
        expect(move(fields(), values, slot("2026-03-29", 1))).toEqual({
            start: "2026-03-29T00:00:00.000Z",
            end: "2026-03-29T02:00:00.000Z",
        });
    });

    it("is refused on the all-day band without an all-day field", () => {
        expect(move(fields(), meeting, { kind: "allDay", day: "2026-11-25" })).toBeUndefined();
    });

    it("shifts the day on a month day and keeps the clock time", () => {
        expect(move(fields(), meeting, { kind: "monthDay", day: "2026-11-20" })).toEqual({
            start: "2026-11-20T08:00:00.000Z",
            end: "2026-11-20T09:30:00.000Z",
        });
    });

    it("keeps the clock time on a month day over the time change", () => {
        // 09:00 CET on the 27th becomes 09:00 CEST on the 30th
        const values = { start: "2026-03-27T08:00:00.000Z", end: "2026-03-27T09:30:00.000Z" };
        expect(move(fields(), values, { kind: "monthDay", day: "2026-03-30" })).toEqual({
            start: "2026-03-30T07:00:00.000Z",
            end: "2026-03-30T08:30:00.000Z",
        });
    });

    it("writes only the start without an end field", () => {
        expect(move(dateOnlyStart, { start: "2026-11-24T08:00:00.000Z" }, slot("2026-11-25", 10))).toEqual({
            start: "2026-11-25T09:00:00.000Z",
        });
    });

    it("writes only the start when the optional end is empty", () => {
        const time = fields({ endOptional: true });
        expect(move(time, { start: "2026-11-24T08:00:00.000Z", end: null }, slot("2026-11-25", 10))).toEqual({
            start: "2026-11-25T09:00:00.000Z",
        });
    });

    it("shifts a dateOnly end by the days of the start", () => {
        const time = fields({ endType: "dateOnly" });
        expect(move(time, { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24" }, slot("2026-11-26", 10))).toEqual({
            start: "2026-11-26T09:00:00.000Z",
            end: "2026-11-26",
        });
    });
});

describe("planMove with date fields and an all-day field", () => {
    const timed = { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z", allDay: false };
    /** 24 and 25 November in Berlin. */
    const twoDays = { start: "2026-11-23T23:00:00.000Z", end: "2026-11-25T23:00:00.000Z", allDay: true };

    it("becomes all day for one day on the all-day band", () => {
        expect(move(withAllDay, timed, { kind: "allDay", day: "2026-11-27" })).toEqual({
            start: "2026-11-26T23:00:00.000Z",
            end: "2026-11-27T23:00:00.000Z",
            allDay: true,
        });
    });

    it("shifts the days of an all-day entry on the all-day band", () => {
        expect(move(withAllDay, twoDays, { kind: "allDay", day: "2026-12-01" })).toEqual({
            start: "2026-11-30T23:00:00.000Z",
            end: "2026-12-02T23:00:00.000Z",
        });
    });

    it("shifts the days of an all-day entry on a month day", () => {
        expect(move(withAllDay, twoDays, { kind: "monthDay", day: "2026-12-01" })).toEqual({
            start: "2026-11-30T23:00:00.000Z",
            end: "2026-12-02T23:00:00.000Z",
        });
    });

    it("makes an all-day entry timed with the default length on a slot", () => {
        expect(move(withAllDay, twoDays, slot("2026-11-25", 10), BERLIN, 45)).toEqual({
            start: "2026-11-25T09:00:00.000Z",
            end: "2026-11-25T09:45:00.000Z",
            allDay: false,
        });
    });

    it("writes no end when an all-day entry with an empty end becomes timed", () => {
        const time = fields({ allDayKey: "allDay", endOptional: true });
        const values = { start: "2026-11-23T23:00:00.000Z", end: "", allDay: true };
        expect(move(time, values, slot("2026-11-25", 10))).toEqual({ start: "2026-11-25T09:00:00.000Z", allDay: false });
    });
});

describe("planMove with a dateOnly start", () => {
    const trip = { start: "2026-11-24", end: "2026-11-26" };

    it("moves to the day of a slot and stays all day", () => {
        expect(move(days, trip, slot("2026-11-30", 10))).toEqual({ start: "2026-11-30", end: "2026-12-02" });
    });

    it("moves on the all-day band and on a month day", () => {
        expect(move(days, trip, { kind: "allDay", day: "2026-11-20" })).toEqual({ start: "2026-11-20", end: "2026-11-22" });
        expect(move(days, trip, { kind: "monthDay", day: "2026-12-31" })).toEqual({ start: "2026-12-31", end: "2027-01-02" });
    });

    it("writes only the start without an end field", () => {
        expect(move(dayStart, { start: "2026-11-24" }, { kind: "monthDay", day: "2026-11-28" })).toEqual({ start: "2026-11-28" });
    });

    it("writes only the start when the optional end is empty", () => {
        const time = fields({ startType: "dateOnly", endType: "dateOnly", endOptional: true });
        expect(move(time, { start: "2026-11-24", end: null }, { kind: "allDay", day: "2026-11-28" })).toEqual({ start: "2026-11-28" });
    });
});

describe("planResize of timed entries", () => {
    const hour = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: BERLIN } };

    it("sets the new end of a dateRange", () => {
        expect(resize(range, hour, slot("2026-11-24", 12))).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T12:00", timeZone: BERLIN },
        });
    });

    it("keeps at least one snap step after the start", () => {
        expect(resize(range, hour, slot("2026-11-24", 8))).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:15", timeZone: BERLIN },
        });
        expect(resize(range, hour, slot("2026-11-24", 9), BERLIN, 30)).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:30", timeZone: BERLIN },
        });
    });

    it("reads the minute 1440 as the next midnight", () => {
        expect(resize(range, hour, { kind: "slot", day: "2026-11-24", minute: 1440 })).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-25T00:00", timeZone: BERLIN },
        });
    });

    it("writes the end in the own zone of a dateRange (Tokyo shown in Berlin)", () => {
        // 05:00 Berlin is 04:00 UTC is 13:00 Tokyo
        expect(resize(range, tokyoMeeting, slot("2026-11-24", 5))).toEqual({
            when: { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T13:00", timeZone: TOKYO },
        });
    });

    it("works on the day the clock goes forward (Berlin 2026-03-29)", () => {
        const values = { when: { startLocal: "2026-03-29T01:00", endLocal: "2026-03-29T01:30", timeZone: BERLIN } };
        expect(resize(range, values, slot("2026-03-29", 4))).toEqual({
            when: { startLocal: "2026-03-29T01:00", endLocal: "2026-03-29T04:00", timeZone: BERLIN },
        });
    });

    it("is refused on another day than the start day", () => {
        expect(resize(range, hour, slot("2026-11-25", 9))).toBeUndefined();
    });

    it("is refused on the all-day band or a month day", () => {
        expect(resize(range, hour, { kind: "allDay", day: "2026-11-24" })).toBeUndefined();
        expect(resize(range, hour, { kind: "monthDay", day: "2026-11-24" })).toBeUndefined();
    });

    it("sets the end field of date fields", () => {
        expect(resize(fields(), { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:00:00.000Z" }, slot("2026-11-24", 12))).toEqual({
            end: "2026-11-24T11:00:00.000Z",
        });
    });

    it("writes the end when the optional end is empty", () => {
        const time = fields({ endOptional: true });
        expect(resize(time, { start: "2026-11-24T08:00:00.000Z", end: null }, slot("2026-11-24", 11, 30))).toEqual({
            end: "2026-11-24T10:30:00.000Z",
        });
    });

    it("is refused without an end field", () => {
        expect(resize(dateOnlyStart, { start: "2026-11-24T08:00:00.000Z" }, slot("2026-11-24", 12))).toBeUndefined();
    });
});

describe("planResize of all-day entries", () => {
    it("sets the new last day of a dateRange", () => {
        expect(resize(range, holiday, { kind: "allDay", day: "2026-11-29" })).toEqual({
            when: { startLocal: "2026-11-24", endLocal: "2026-11-30", allDay: true },
        });
    });

    it("keeps at least the first day", () => {
        expect(resize(range, holiday, { kind: "monthDay", day: "2026-11-20" })).toEqual({
            when: { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true },
        });
    });

    it("is refused on a slot", () => {
        expect(resize(range, holiday, slot("2026-11-24", 12))).toBeUndefined();
    });

    it("sets the end of date fields with an all-day field to the start of the day after", () => {
        const values = { start: "2026-11-23T23:00:00.000Z", end: "2026-11-24T23:00:00.000Z", allDay: true };
        expect(resize(withAllDay, values, { kind: "monthDay", day: "2026-11-27" })).toEqual({ end: "2026-11-27T23:00:00.000Z" });
    });

    it("sets a dateOnly end to the last day", () => {
        expect(resize(days, { start: "2026-11-24", end: "2026-11-24" }, { kind: "allDay", day: "2026-11-28" })).toEqual({ end: "2026-11-28" });
        expect(resize(days, { start: "2026-11-24", end: "2026-11-26" }, { kind: "monthDay", day: "2026-11-01" })).toEqual({ end: "2026-11-24" });
    });

    it("is refused for a dateOnly start without an end field", () => {
        expect(resize(dayStart, { start: "2026-11-24" }, { kind: "allDay", day: "2026-11-28" })).toBeUndefined();
    });
});

describe("planCreate", () => {
    it("makes a timed dateRange in the display zone with the default length", () => {
        expect(planCreate({ time: range, start: slot("2026-11-24", 9), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: BERLIN },
        });
    });

    it("gives a timed dateRange in the repeated hour of the fall-back day the wall clock length (Berlin 2026-10-25)", () => {
        expect(planCreate({ time: range, start: slot("2026-10-25", 2), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-10-25T02:00", endLocal: "2026-10-25T03:00", timeZone: BERLIN },
        });
        expect(planCreate({ time: range, start: slot("2026-10-25", 2, 30), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-10-25T02:30", endLocal: "2026-10-25T03:30", timeZone: BERLIN },
        });
        expect(planCreate({ time: range, start: slot("2026-10-25", 2, 45), end: slot("2026-10-25", 2, 45), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-10-25T02:45", endLocal: "2026-10-25T03:45", timeZone: BERLIN },
        });
    });

    it("orders a dragged dateRange create by wall clock time in the repeated hour", () => {
        expect(planCreate({ time: range, start: slot("2026-10-25", 2, 45), end: slot("2026-10-25", 2, 15), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-10-25T02:15", endLocal: "2026-10-25T02:45", timeZone: BERLIN },
        });
    });

    it("makes a timed dateRange from start to end, also when dragged upwards", () => {
        expect(planCreate({ time: range, start: slot("2026-11-24", 9), end: slot("2026-11-24", 10, 30), displayZone: TOKYO })).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: TOKYO },
        });
        expect(planCreate({ time: range, start: slot("2026-11-24", 10, 30), end: slot("2026-11-24", 9), displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:30", timeZone: BERLIN },
        });
    });

    it("makes an all-day dateRange from the first to the last day", () => {
        expect(planCreate({ time: range, start: { kind: "allDay", day: "2026-11-24" }, end: { kind: "allDay", day: "2026-11-26" }, displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-11-24", endLocal: "2026-11-27", allDay: true },
        });
        expect(planCreate({ time: range, start: { kind: "monthDay", day: "2026-11-24" }, displayZone: BERLIN })).toEqual({
            when: { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true },
        });
    });

    it("makes timed date fields with the default duration", () => {
        expect(planCreate({ time: fields({ defaultDuration: 30 }), start: slot("2026-11-24", 9), displayZone: BERLIN })).toEqual({
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T08:30:00.000Z",
        });
    });

    it("sets the all-day field false for a slot", () => {
        expect(planCreate({ time: withAllDay, start: slot("2026-11-24", 9), end: slot("2026-11-24", 11), displayZone: BERLIN })).toEqual({
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T10:00:00.000Z",
            allDay: false,
        });
    });

    it("makes all-day date fields from the start of the first day to the start of the day after the last", () => {
        expect(planCreate({ time: withAllDay, start: { kind: "monthDay", day: "2026-11-24" }, end: { kind: "monthDay", day: "2026-11-25" }, displayZone: BERLIN })).toEqual({
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-25T23:00:00.000Z",
            allDay: true,
        });
    });

    it("makes a timed entry at the start of the day for date fields without an all-day field", () => {
        expect(planCreate({ time: fields(), start: { kind: "monthDay", day: "2026-11-24" }, displayZone: BERLIN })).toEqual({
            start: "2026-11-23T23:00:00.000Z",
            end: "2026-11-24T00:00:00.000Z",
        });
    });

    it("writes only the start without an end field", () => {
        expect(planCreate({ time: dateOnlyStart, start: slot("2026-11-24", 9), displayZone: BERLIN })).toEqual({ start: "2026-11-24T08:00:00.000Z" });
        expect(planCreate({ time: dayStart, start: slot("2026-11-24", 9), displayZone: BERLIN })).toEqual({ start: "2026-11-24" });
    });

    it("makes days for a dateOnly start, the end is the last day", () => {
        expect(planCreate({ time: days, start: slot("2026-11-24", 9), end: slot("2026-11-26", 10), displayZone: BERLIN })).toEqual({
            start: "2026-11-24",
            end: "2026-11-26",
        });
        expect(planCreate({ time: days, start: { kind: "monthDay", day: "2026-11-24" }, displayZone: BERLIN })).toEqual({
            start: "2026-11-24",
            end: "2026-11-24",
        });
    });
});

describe("round trip", () => {
    it("a moved foreign-zone entry shows at the drop place", () => {
        const patch = move(range, tokyoMeeting, slot("2026-11-24", 3));
        const occurrence = occurrenceOf({ ...patch }, range, BERLIN);
        expect(occurrence.startLocal).toBe("2026-11-24T03:00");
        expect(occurrence.endLocal).toBe("2026-11-24T04:00");
    });

    it("a created all-day entry of date fields shows on its days", () => {
        const values = planCreate({ time: withAllDay, start: { kind: "allDay", day: "2026-11-24" }, end: { kind: "allDay", day: "2026-11-25" }, displayZone: BERLIN });
        const occurrence = occurrenceOf(values, withAllDay, BERLIN);
        expect([occurrence.startLocal, occurrence.endLocal, occurrence.allDay]).toEqual(["2026-11-24", "2026-11-26", true]);
    });
});

describe("isNoChange", () => {
    /** The record of a test and the patch a plan gives for it. */
    function planned(time: ICalendarTime, values: Record<string, unknown>, plan: (occurrence: ICalendarOccurrence) => CalendarPatch) {
        const occurrence = occurrenceOf(values, time);
        const patch = plan(occurrence);
        if (!patch) throw new Error("test plan gives no patch");
        return { record: occurrence.record, patch };
    }

    const moveTo = (time: ICalendarTime, target: CalendarTarget) => (occurrence: ICalendarOccurrence) =>
        planMove({ time, occurrence, target, displayZone: BERLIN, defaultDurationMinutes: 60 });
    const resizeTo = (time: ICalendarTime, target: CalendarTarget) => (occurrence: ICalendarOccurrence) =>
        planResize({ time, occurrence, target, displayZone: BERLIN, snapMinutes: 15 });

    it("is true for a dateRange moved to the same slot", () => {
        const { record, patch } = planned(range, berlinMeeting, moveTo(range, slot("2026-11-24", 9)));
        expect(isNoChange(range, record, patch)).toBe(true);
    });

    it("is false for a dateRange moved to another slot", () => {
        const { record, patch } = planned(range, berlinMeeting, moveTo(range, slot("2026-11-24", 9, 15)));
        expect(isNoChange(range, record, patch)).toBe(false);
    });

    it("is true for a dateRange resized to the same end", () => {
        const { record, patch } = planned(range, berlinMeeting, resizeTo(range, slot("2026-11-24", 10, 30)));
        expect(isNoChange(range, record, patch)).toBe(true);
        const longer = planned(range, berlinMeeting, resizeTo(range, slot("2026-11-24", 11)));
        expect(isNoChange(range, longer.record, longer.patch)).toBe(false);
    });

    it("is true for an all-day dateRange moved to its own days", () => {
        const { record, patch } = planned(range, holiday, moveTo(range, { kind: "allDay", day: "2026-11-24" }));
        expect(isNoChange(range, record, patch)).toBe(true);
    });

    it("is false when a timed dateRange becomes all day on its own day", () => {
        const { record, patch } = planned(range, berlinMeeting, moveTo(range, { kind: "allDay", day: "2026-11-24" }));
        expect(isNoChange(range, record, patch)).toBe(false);
    });

    it("is true when the stored local times have seconds and the zone has another spelling", () => {
        const values = { when: { startLocal: "2026-11-24T09:00:00", endLocal: "2026-11-24T10:00:00", timeZone: "Etc/UTC" } };
        const { record, patch } = planned(range, values, moveTo(range, slot("2026-11-24", 10)));
        expect(isNoChange(range, record, patch)).toBe(true);
    });

    it("is false when the stored dateRange has no zone, the write adds one", () => {
        const values = { when: { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" } };
        const { record, patch } = planned(range, values, moveTo(range, slot("2026-11-24", 9)));
        expect(isNoChange(range, record, patch)).toBe(false);
    });

    it("is true for date fields moved to the same slot and resized to the same end", () => {
        const values = { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z" };
        const moved = planned(fields(), values, moveTo(fields(), slot("2026-11-24", 9)));
        expect(isNoChange(fields(), moved.record, moved.patch)).toBe(true);
        const resized = planned(fields(), values, resizeTo(fields(), slot("2026-11-24", 10, 30)));
        expect(isNoChange(fields(), resized.record, resized.patch)).toBe(true);
        const later = planned(fields(), values, moveTo(fields(), slot("2026-11-24", 10)));
        expect(isNoChange(fields(), later.record, later.patch)).toBe(false);
    });

    it("is true for dateOnly fields moved to the same day", () => {
        const { record, patch } = planned(days, { start: "2026-11-24", end: "2026-11-26" }, moveTo(days, { kind: "monthDay", day: "2026-11-24" }));
        expect(isNoChange(days, record, patch)).toBe(true);
    });

    it("is false when the record does not have a field of the patch", () => {
        const withFlag = fields({ allDayKey: "allDay" });
        const values = { start: "2026-11-24T08:00:00.000Z", end: "2026-11-24T09:30:00.000Z" };
        expect(isNoChange(withFlag, occurrenceOf(values, withFlag).record, { allDay: true })).toBe(false);
    });
});
