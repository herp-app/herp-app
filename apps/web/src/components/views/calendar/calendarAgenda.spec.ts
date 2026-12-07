import { describe, expect, it } from "vitest";
import { addDays, toInstant, type Day } from "herp-times";
import { agendaDaysOf, type ICalendarAgendaDay } from "./calendarAgenda";
import type { ICalendarOccurrence } from "./calendarTypes";

/**
 * @file Unit tests of the agenda list. The agenda lists the shown days that have entries, and an
 * entry on every shown day it touches, with marks when it began before or goes on after that day.
 * Background entries and days without entries are left out, hidden weekend days are never listed.
 * Everything works on local texts and days, so the results are the same in every process zone
 * (TZ=America/Los_Angeles, TZ=Pacific/Auckland).
 */

const ZONE = "Europe/Berlin";

/** All days of November 2026. */
const NOVEMBER: Day[] = Array.from({ length: 30 }, (_, index) => addDays("2026-11-01", index));
/** November 2026 without Saturday and Sunday (2026-11-01 is a Sunday). */
const NOVEMBER_WORK_DAYS: Day[] = NOVEMBER.filter((_, index) => index % 7 !== 0 && index % 7 !== 6);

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

/** The parts of the agenda a test compares: per day the ids with their marks. */
function view(days: ICalendarAgendaDay[]) {
    return days.map((entry) => ({
        day: entry.day,
        entries: entry.entries.map((item) => ({
            id: item.occurrence.id,
            before: item.continuesBefore,
            after: item.continuesAfter,
        })),
    }));
}

describe("agendaDaysOf", () => {
    it("returns no days without entries", () => {
        expect(agendaDaysOf(NOVEMBER, [])).toEqual([]);
    });

    it("lists a multi-day all-day entry on each of its days with marks", () => {
        // Monday 2026-11-02 to Wednesday 2026-11-04
        const result = agendaDaysOf(NOVEMBER, [allDay("trip", "2026-11-02", "2026-11-05")]);
        expect(view(result)).toEqual([
            { day: "2026-11-02", entries: [{ id: "trip", before: false, after: true }] },
            { day: "2026-11-03", entries: [{ id: "trip", before: true, after: true }] },
            { day: "2026-11-04", entries: [{ id: "trip", before: true, after: false }] },
        ]);
    });

    it("lists a timed entry over midnight on both days, an end at midnight stays on its day", () => {
        const result = agendaDaysOf(NOVEMBER, [
            timed("night", "2026-11-10T22:00", "2026-11-11T02:00"),
            timed("evening", "2026-11-12T20:00", "2026-11-13T00:00"),
        ]);
        expect(view(result)).toEqual([
            { day: "2026-11-10", entries: [{ id: "night", before: false, after: true }] },
            { day: "2026-11-11", entries: [{ id: "night", before: true, after: false }] },
            { day: "2026-11-12", entries: [{ id: "evening", before: false, after: false }] },
        ]);
    });

    it("marks an entry that began before the first shown day", () => {
        const result = agendaDaysOf(NOVEMBER, [allDay("long", "2026-10-30", "2026-11-02")]);
        expect(view(result)).toEqual([
            { day: "2026-11-01", entries: [{ id: "long", before: true, after: false }] },
        ]);
    });

    it("puts all-day entries first, then timed entries by start", () => {
        const result = agendaDaysOf(NOVEMBER, [
            timed("late", "2026-11-17T14:00", "2026-11-17T15:00"),
            timed("short", "2026-11-17T09:00", "2026-11-17T09:30"),
            timed("long", "2026-11-17T09:00", "2026-11-17T12:00"),
            allDay("today", "2026-11-17", "2026-11-18"),
            allDay("week", "2026-11-16", "2026-11-21"),
            allDay("twoDays", "2026-11-17", "2026-11-19"),
        ]);
        expect(result.map((entry) => entry.day)).toEqual(["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"]);
        expect(result[1].entries.map((item) => item.occurrence.id)).toEqual(["week", "twoDays", "today", "long", "short", "late"]);
    });

    it("never lists hidden weekend days", () => {
        const result = agendaDaysOf(NOVEMBER_WORK_DAYS, [
            // Friday 2026-11-06 to Monday 2026-11-09
            allDay("weekend", "2026-11-06", "2026-11-10"),
            timed("saturday", "2026-11-14T10:00", "2026-11-14T12:00"),
        ]);
        expect(view(result)).toEqual([
            { day: "2026-11-06", entries: [{ id: "weekend", before: false, after: true }] },
            { day: "2026-11-09", entries: [{ id: "weekend", before: true, after: false }] },
        ]);
    });

    it("leaves out background entries and days that only have them", () => {
        const result = agendaDaysOf(NOVEMBER, [
            allDay("holiday", "2026-11-05", "2026-11-07", true),
            timed("shift", "2026-11-06T08:00", "2026-11-06T16:00", true),
            timed("meeting", "2026-11-06T09:00", "2026-11-06T10:00"),
        ]);
        expect(view(result)).toEqual([
            { day: "2026-11-06", entries: [{ id: "meeting", before: false, after: false }] },
        ]);
    });

    it("leaves out entries outside the shown days", () => {
        const result = agendaDaysOf(NOVEMBER, [
            allDay("december", "2026-12-01", "2026-12-03"),
            timed("october", "2026-10-31T10:00", "2026-10-31T11:00"),
        ]);
        expect(result).toEqual([]);
    });
});
