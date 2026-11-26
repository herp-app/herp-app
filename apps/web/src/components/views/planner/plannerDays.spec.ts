import { describe, expect, it } from "vitest";
import {
    millisUntilDayEnd,
    plannerDaysOf,
    plannerFirstDayOfWeekOf,
    plannerWeeksOf,
} from "./plannerDays";

/**
 * @file Unit tests of the days a planner shows. They check the weeks and the first day of a week
 * with their defaults and limits, the window that always starts on a week start, hidden weekends,
 * the week separators, today and the past days, and the time until the next day in a zone. Days are
 * plain "YYYY-MM-DD" math, so the results are the same in every process zone. test:tz runs this
 * spec also in America/Los_Angeles and Pacific/Auckland.
 */

const shown = (days: ReturnType<typeof plannerDaysOf>["days"]) => days.map((entry) => entry.day);

describe("plannerWeeksOf", () => {
    it("gives 4 weeks when the view sets none", () => {
        expect(plannerWeeksOf(undefined)).toBe(4);
        expect(plannerWeeksOf({})).toBe(4);
    });

    it("takes the weeks of the view and cuts a fraction", () => {
        expect(plannerWeeksOf({ weeks: 2 })).toBe(2);
        expect(plannerWeeksOf({ weeks: 2.7 })).toBe(2);
        expect(plannerWeeksOf({ weeks: 1 })).toBe(1);
    });

    it("gives the default for zero, a negative number or no number", () => {
        expect(plannerWeeksOf({ weeks: 0 })).toBe(4);
        expect(plannerWeeksOf({ weeks: 0.5 })).toBe(4);
        expect(plannerWeeksOf({ weeks: -3 })).toBe(4);
        expect(plannerWeeksOf({ weeks: Number.NaN })).toBe(4);
    });

    it("never gives more than 52 weeks", () => {
        expect(plannerWeeksOf({ weeks: 52 })).toBe(52);
        expect(plannerWeeksOf({ weeks: 60 })).toBe(52);
        expect(plannerWeeksOf({ weeks: Number.POSITIVE_INFINITY })).toBe(52);
    });
});

describe("plannerFirstDayOfWeekOf", () => {
    it("gives Monday when the view sets none", () => {
        expect(plannerFirstDayOfWeekOf(undefined)).toBe(1);
        expect(plannerFirstDayOfWeekOf({})).toBe(1);
    });

    it("takes an ISO weekday of the view", () => {
        expect(plannerFirstDayOfWeekOf({ firstDayOfWeek: 7 })).toBe(7);
        expect(plannerFirstDayOfWeekOf({ firstDayOfWeek: 3 })).toBe(3);
    });

    it("gives Monday for a number that is no ISO weekday", () => {
        for (const wrong of [0, 8, 2.5, -1]) {
            expect(plannerFirstDayOfWeekOf({ firstDayOfWeek: wrong as 1 })).toBe(1);
        }
    });
});

describe("plannerDaysOf", () => {
    it("shows 4 weeks from the Monday of the start day", () => {
        const window = plannerDaysOf("2026-11-26", undefined, "2026-11-25");
        expect(window.firstDay).toBe("2026-11-23");
        expect(window.endDay).toBe("2026-12-21");
        expect(window.days).toHaveLength(28);
        expect(window.days[0].day).toBe("2026-11-23");
        expect(window.days[27].day).toBe("2026-12-20");
        expect(window.days[0].weekday).toBe(1);
        expect(window.days[6].weekday).toBe(7);
    });

    it("marks today and the days before it", () => {
        const { days } = plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-11-25");
        expect(days.map((entry) => entry.isToday)).toEqual([false, false, true, false, false, false, false]);
        expect(days.map((entry) => entry.isPast)).toEqual([true, true, false, false, false, false, false]);
    });

    it("marks no day as today or past when today lies before the window", () => {
        const { days } = plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-11-01");
        expect(days.some((entry) => entry.isToday || entry.isPast)).toBe(false);
    });

    it("marks every day as past when today lies after the window", () => {
        const { days } = plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-12-24");
        expect(days.every((entry) => entry.isPast && !entry.isToday)).toBe(true);
    });

    it("separates the weeks on the first day of each week", () => {
        const { days } = plannerDaysOf("2026-11-23", { weeks: 3 }, "2026-11-23");
        expect(days.filter((entry) => entry.startsWeek).map((entry) => entry.day))
            .toEqual(["2026-11-23", "2026-11-30", "2026-12-07"]);
    });

    it("hides Saturday and Sunday but keeps the window end", () => {
        const window = plannerDaysOf("2026-11-23", { hideWeekends: true }, "2026-11-23");
        expect(window.days).toHaveLength(20);
        expect(window.days.some((entry) => entry.weekday >= 6)).toBe(false);
        expect(window.days[4].day).toBe("2026-11-27");
        expect(window.days[5].day).toBe("2026-11-30");
        expect(window.endDay).toBe("2026-12-21");
    });

    it("starts a week on Sunday when the view says so", () => {
        const window = plannerDaysOf("2026-11-26", { weeks: 1, firstDayOfWeek: 7 }, "2026-11-26");
        expect(window.firstDay).toBe("2026-11-22");
        expect(shown(window.days)).toEqual([
            "2026-11-22", "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28",
        ]);
        expect(window.days[0].startsWeek).toBe(true);
        expect(window.days[1].startsWeek).toBe(false);
    });

    it("puts the week separator on the first shown day when the week start is hidden", () => {
        const { days } = plannerDaysOf("2026-11-26", { weeks: 2, firstDayOfWeek: 7, hideWeekends: true }, "2026-11-26");
        expect(days[0].day).toBe("2026-11-23");
        expect(days.filter((entry) => entry.startsWeek).map((entry) => entry.day)).toEqual(["2026-11-23", "2026-11-30"]);
    });

    it("keeps a start day that already is the week start", () => {
        expect(plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-11-23").firstDay).toBe("2026-11-23");
    });

    it("runs over a year border and a time change with whole days", () => {
        expect(shown(plannerDaysOf("2026-12-30", { weeks: 1 }, "2026-12-30").days)).toEqual([
            "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03",
        ]);
        // 2026-10-25 has 25 hours in Berlin, the days stay one apart
        expect(shown(plannerDaysOf("2026-10-22", { weeks: 1 }, "2026-10-22").days)).toEqual([
            "2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25",
        ]);
    });

    it("follows the weeks of the view", () => {
        expect(plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-11-23").days).toHaveLength(7);
        expect(plannerDaysOf("2026-11-23", { weeks: 1 }, "2026-11-23").endDay).toBe("2026-11-30");
        expect(plannerDaysOf("2026-11-23", { weeks: 99 }, "2026-11-23").days).toHaveLength(52 * 7);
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
