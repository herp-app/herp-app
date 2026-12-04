import { describe, expect, it } from "vitest";
import type { Day } from "herp-times";
import { calendarDaysOf, calendarRangeLabelOf, calendarStep } from "./calendarDays";

/**
 * @file Unit tests of the days a calendar shows in each mode around an anchor day, the step of the
 * arrows and the title of the shown range. A day is a calendar day without a zone, so no result may
 * move with the zone of the process (the specs also run under America/Los_Angeles and Pacific/Auckland).
 */

const monday = { firstDayOfWeek: 1, hideWeekends: false };
const sunday = { firstDayOfWeek: 7, hideWeekends: false };
const today: Day = "2026-11-25";

const dayList = (result: { days: Array<{ day: Day }> }): Array<Day> => result.days.map((entry) => entry.day);

describe("calendarDaysOf", () => {
    it("shows the week of the anchor from the first day of the week", () => {
        const week = calendarDaysOf("week", "2026-11-25", monday, today);
        expect(week.firstDay).toBe("2026-11-23");
        expect(week.endDay).toBe("2026-11-30");
        expect(dayList(week)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
        expect(week.days[0]).toEqual({ day: "2026-11-23", weekday: 1, isToday: false, isPast: true, startsWeek: true });
        expect(week.days[2]).toMatchObject({ isToday: true, isPast: false, startsWeek: false });
    });

    it("starts the week on Sunday when the setup says so", () => {
        const week = calendarDaysOf("week", "2026-11-25", sunday, today);
        expect(week.firstDay).toBe("2026-11-22");
        expect(week.endDay).toBe("2026-11-29");
        expect(week.days.map((entry) => entry.weekday)).toEqual([7, 1, 2, 3, 4, 5, 6]);
    });

    it("drops Saturday and Sunday from the week but keeps them in the window", () => {
        const week = calendarDaysOf("week", "2026-11-29", { firstDayOfWeek: 1, hideWeekends: true }, today);
        expect(week.firstDay).toBe("2026-11-23");
        expect(week.endDay).toBe("2026-11-30");
        expect(dayList(week)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
    });

    it("shows Monday to Friday of the ISO week of the anchor in the work week", () => {
        for (const anchor of ["2026-11-23", "2026-11-28", "2026-11-29"] as Array<Day>) {
            const workWeek = calendarDaysOf("workWeek", anchor, sunday, today);
            expect(workWeek.firstDay).toBe("2026-11-23");
            expect(workWeek.endDay).toBe("2026-11-28");
            expect(dayList(workWeek)).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27"]);
        }
        expect(calendarDaysOf("workWeek", "2026-11-22", monday, today).firstDay).toBe("2026-11-16");
    });

    it("shows the anchor alone in the day mode", () => {
        const day = calendarDaysOf("day", "2026-11-28", { firstDayOfWeek: 1, hideWeekends: true }, today);
        expect(day.firstDay).toBe("2026-11-28");
        expect(day.endDay).toBe("2026-11-29");
        expect(day.days).toEqual([{ day: "2026-11-28", weekday: 6, isToday: false, isPast: false, startsWeek: true }]);
    });

    it("shows six weeks from the week of the first day of the month", () => {
        // November 2026 starts on a Sunday and ends on a Monday
        const month = calendarDaysOf("month", "2026-11-25", monday, today);
        expect(month.firstDay).toBe("2026-10-26");
        expect(month.endDay).toBe("2026-12-07");
        expect(month.days).toHaveLength(42);
        expect(month.days.filter((entry) => entry.startsWeek).map((entry) => entry.day)).toEqual([
            "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30",
        ]);
        const withSunday = calendarDaysOf("month", "2026-11-01", sunday, today);
        expect(withSunday.firstDay).toBe("2026-11-01");
        // five weeks cover the month, the sixth row keeps the height the same
        expect(withSunday.endDay).toBe("2026-12-13");
        expect(withSunday.days).toHaveLength(42);
    });

    it("always shows six rows, also for a month of four whole weeks", () => {
        const sunday = { firstDayOfWeek: 7, hideWeekends: false };
        const month = calendarDaysOf("month", "2026-02-14", sunday, today);
        expect(month.firstDay).toBe("2026-02-01");
        expect(month.endDay).toBe("2026-03-15");
        expect(month.days).toHaveLength(42);
    });

    it("drops the weekend days from the month", () => {
        const month = calendarDaysOf("month", "2026-11-25", { firstDayOfWeek: 1, hideWeekends: true }, today);
        expect(month.firstDay).toBe("2026-10-26");
        expect(month.endDay).toBe("2026-12-07");
        expect(month.days).toHaveLength(30);
        expect(month.days.every((entry) => entry.weekday <= 5)).toBe(true);
    });

    it("shows the days of the month of the anchor in the agenda", () => {
        const agenda = calendarDaysOf("agenda", "2026-02-14", { firstDayOfWeek: 1, hideWeekends: true }, today);
        expect(agenda.firstDay).toBe("2026-02-01");
        expect(agenda.endDay).toBe("2026-03-01");
        expect(agenda.days).toHaveLength(28);
        expect(agenda.days[0]).toMatchObject({ day: "2026-02-01", weekday: 7, startsWeek: true });
        // the weeks start on the first day of the week of the setup
        expect(agenda.days.filter((entry) => entry.startsWeek).map((entry) => entry.day)).toEqual([
            "2026-02-01", "2026-02-02", "2026-02-09", "2026-02-16", "2026-02-23",
        ]);
    });

    it("keeps the days over a year end and a clock change", () => {
        const week = calendarDaysOf("week", "2026-12-31", monday, today);
        expect(week.firstDay).toBe("2026-12-28");
        expect(week.endDay).toBe("2027-01-04");
        const clockChange = calendarDaysOf("week", "2026-10-25", monday, today);
        expect(dayList(clockChange)).toEqual(["2026-10-19", "2026-10-20", "2026-10-21", "2026-10-22", "2026-10-23", "2026-10-24", "2026-10-25"]);
    });
});

describe("calendarStep", () => {
    it("moves a week, a work week or a day", () => {
        expect(calendarStep("week", "2026-11-25", 1)).toBe("2026-12-02");
        expect(calendarStep("workWeek", "2026-11-25", -1)).toBe("2026-11-18");
        expect(calendarStep("day", "2026-12-31", 1)).toBe("2027-01-01");
        expect(calendarStep("day", "2026-03-01", -1)).toBe("2026-02-28");
    });

    it("moves a month in the month and the agenda", () => {
        expect(calendarStep("month", "2026-11-25", 1)).toBe("2026-12-25");
        expect(calendarStep("agenda", "2026-01-31", 1)).toBe("2026-02-28");
        expect(calendarStep("month", "2026-01-15", -1)).toBe("2025-12-15");
    });
});

describe("calendarRangeLabelOf", () => {
    it("names the first and the last shown day of a week", () => {
        const week = calendarDaysOf("week", "2026-11-25", monday, today);
        expect(calendarRangeLabelOf("week", week.days, "en-US")).toBe("11/23/2026 – 11/29/2026");
        const workWeek = calendarDaysOf("workWeek", "2026-11-25", monday, today);
        expect(calendarRangeLabelOf("workWeek", workWeek.days, "de-DE")).toBe("23.11.2026 – 27.11.2026");
    });

    it("names the weekday and the date of a day", () => {
        const day = calendarDaysOf("day", "2026-11-25", monday, today);
        expect(calendarRangeLabelOf("day", day.days, "en-US")).toBe("Wed, 11/25/2026");
        expect(calendarRangeLabelOf("day", day.days, "de-DE")).toBe("Mi, 25.11.2026");
    });

    it("names the month and the year of the month and the agenda", () => {
        const month = calendarDaysOf("month", "2026-11-25", monday, today);
        expect(calendarRangeLabelOf("month", month.days, "en-US")).toBe("November 2026");
        expect(calendarRangeLabelOf("month", month.days, "de-DE")).toBe("November 2026");
        const december = calendarDaysOf("month", "2026-12-01", { firstDayOfWeek: 1, hideWeekends: true }, today);
        expect(calendarRangeLabelOf("month", december.days, "de-DE")).toBe("Dezember 2026");
        const agenda = calendarDaysOf("agenda", "2026-03-31", monday, today);
        expect(calendarRangeLabelOf("agenda", agenda.days, "en-US")).toBe("March 2026");
    });

    it("gives an empty text without days", () => {
        expect(calendarRangeLabelOf("week", [], "en-US")).toBe("");
        expect(calendarRangeLabelOf("month", [], "en-US")).toBe("");
    });
});
