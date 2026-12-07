import { describe, expect, it } from "vitest";
import { isoWeekdayOr, millisUntilDayEnd, windowDaysOf } from "./viewDays";

/**
 * @file Unit tests of the days a time view (planner, calendar) shows: a number of days from a first
 * day, hidden weekends, the start of each week, today and the past, a weekday with a fallback, and
 * the time until the next day in a zone. Days are plain "YYYY-MM-DD" math, so the results are the
 * same in every process zone. test:tz runs this spec also in America/Los_Angeles and
 * Pacific/Auckland.
 */

const shown = (days: ReturnType<typeof windowDaysOf>) => days.map((entry) => entry.day);

describe("windowDaysOf", () => {
    it("gives the days from the first day on, with weekday, today and past", () => {
        const days = windowDaysOf("2026-11-23", 3, "2026-11-24");
        expect(days).toEqual([
            { day: "2026-11-23", weekday: 1, isToday: false, isPast: true, startsWeek: true },
            { day: "2026-11-24", weekday: 2, isToday: true, isPast: false, startsWeek: false },
            { day: "2026-11-25", weekday: 3, isToday: false, isPast: false, startsWeek: false },
        ]);
    });

    it("starts a week every seven days from the first day", () => {
        const days = windowDaysOf("2026-11-23", 14, "2026-11-01");
        expect(days.filter((entry) => entry.startsWeek).map((entry) => entry.day)).toEqual(["2026-11-23", "2026-11-30"]);
    });

    it("leaves out Saturday and Sunday when weekends are hidden, and the next shown day starts the week", () => {
        const days = windowDaysOf("2026-11-28", 7, "2026-11-01", true);
        expect(shown(days)).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
        expect(days[0].startsWeek).toBe(true);
    });

    it("crosses a month and a year", () => {
        expect(shown(windowDaysOf("2026-12-30", 4, "2026-01-01"))).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    });

    it("gives no days for a count below one", () => {
        expect(windowDaysOf("2026-11-23", 0, "2026-11-23")).toEqual([]);
    });
});

describe("isoWeekdayOr", () => {
    it("takes an ISO weekday from 1 to 7", () => {
        expect(isoWeekdayOr(1, 3)).toBe(1);
        expect(isoWeekdayOr(7, 3)).toBe(7);
    });

    it("falls back for a value that is no ISO weekday", () => {
        expect(isoWeekdayOr(undefined, 1)).toBe(1);
        expect(isoWeekdayOr(0, 1)).toBe(1);
        expect(isoWeekdayOr(8, 1)).toBe(1);
        expect(isoWeekdayOr(2.5, 1)).toBe(1);
    });
});

describe("millisUntilDayEnd", () => {
    it("gives the time until the next day starts in the zone", () => {
        // the next Berlin day starts at 23:00 UTC in winter
        expect(millisUntilDayEnd("2026-11-24", "Europe/Berlin", Date.parse("2026-11-24T22:30:00Z"))).toBe(30 * 60 * 1000);
        // the next Auckland day starts at 11:00 UTC (UTC+13 in summer)
        expect(millisUntilDayEnd("2026-11-24", "Pacific/Auckland", Date.parse("2026-11-24T10:00:00Z"))).toBe(60 * 60 * 1000);
    });

    it("counts a day with 25 hours", () => {
        expect(millisUntilDayEnd("2026-10-25", "Europe/Berlin", Date.parse("2026-10-24T22:00:00Z"))).toBe(25 * 60 * 60 * 1000);
    });

    it("gives 0 when the day is already over", () => {
        expect(millisUntilDayEnd("2026-11-24", "Europe/Berlin", Date.parse("2026-11-25T08:00:00Z"))).toBe(0);
    });
});
