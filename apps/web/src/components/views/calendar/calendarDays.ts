import type { CalendarMode } from "herp-types";
import { addDays, addMonths, daysBetween, formatInZone, startOfMonth, startOfWeek, type Day } from "herp-times";
import { dayLabelOf, rangeLabelOf } from "../time/dayFormat";
import { windowDaysOf, type IViewDay } from "../time/viewDays";
import type { ICalendarSetup } from "./calendarTypes";

/**
 * @file The days a calendar shows in a mode around an anchor day, the step of the arrows and the
 * title of the shown range. The window (first day to end day) is what the calendar loads. Hidden
 * weekend days stay inside the window, they are only not shown. Today comes from the caller in the
 * display zone. All of this is plain day math from herp-times, so no zone of the process or the
 * browser changes a day. No React here.
 */

/** The window of a mode and its shown days. */
export interface ICalendarWindowDays {
    /** The first day of the window. */
    firstDay: Day;
    /** The day after the last day of the window. */
    endDay: Day;
    /** The shown days in order. */
    days: Array<IViewDay>;
}

type DaySetup = Pick<ICalendarSetup, "firstDayOfWeek" | "hideWeekends">;

const MONDAY = 1;
const WEEK = 7;
const WORK_DAYS = 5;

function windowOf(firstDay: Day, count: number, today: Day, hideWeekends: boolean): ICalendarWindowDays {
    return { firstDay, endDay: addDays(firstDay, count), days: windowDaysOf(firstDay, count, today, hideWeekends) };
}

/** The month grid always has six rows, so its height does not jump between months (Johannes, 2026-11-25). */
const MONTH_ROWS = 6;

/** Six whole weeks from the week of the first day of the month of the anchor. */
function monthGridOf(anchor: Day, setup: DaySetup, today: Day): ICalendarWindowDays {
    const firstDay = startOfWeek(startOfMonth(anchor), setup.firstDayOfWeek);
    return windowOf(firstDay, MONTH_ROWS * WEEK, today, setup.hideWeekends);
}

/** All days of the month of the anchor. The weeks start on the first day of the week of the setup. */
function agendaOf(anchor: Day, setup: DaySetup, today: Day): ICalendarWindowDays {
    const firstDay = startOfMonth(anchor);
    const endDay = addMonths(firstDay, 1);
    // count from the start of the week, so the week starts fall on the right days
    const weekStart = startOfWeek(firstDay, setup.firstDayOfWeek);
    const days = windowDaysOf(weekStart, daysBetween(weekStart, endDay), today)
        .filter((entry) => entry.day >= firstDay);
    days[0] = { ...days[0], startsWeek: true };
    return { firstDay, endDay, days };
}

/** The window and the shown days of a mode around the anchor day. */
export function calendarDaysOf(mode: CalendarMode, anchor: Day, setup: DaySetup, today: Day): ICalendarWindowDays {
    switch (mode) {
        case "week":
            return windowOf(startOfWeek(anchor, setup.firstDayOfWeek), WEEK, today, setup.hideWeekends);
        case "workWeek":
            // always Monday to Friday of the ISO week, the setup of the week does not matter
            return windowOf(startOfWeek(anchor, MONDAY), WORK_DAYS, today, false);
        case "day":
            return windowOf(anchor, 1, today, false);
        case "month":
            return monthGridOf(anchor, setup, today);
        case "agenda":
            return agendaOf(anchor, setup, today);
    }
}

/** The anchor after one click on an arrow: a week, a day or a month forward or back. */
export function calendarStep(mode: CalendarMode, anchor: Day, direction: 1 | -1): Day {
    switch (mode) {
        case "week":
        case "workWeek":
            return addDays(anchor, WEEK * direction);
        case "day":
            return addDays(anchor, direction);
        case "month":
        case "agenda":
            return addMonths(anchor, direction);
    }
}

/** The month and the year of a day, e.g. "November 2026". Formatted at UTC midnight like dayFormat. */
function monthLabelOf(day: Day, locale: string): string {
    return formatInZone(`${day}T00:00:00.000Z`, "UTC", locale, { month: "long", year: "numeric" });
}

/** The title of the shown range in the toolbar. Empty without days. */
export function calendarRangeLabelOf(mode: CalendarMode, days: ReadonlyArray<IViewDay>, locale: string): string {
    if (days.length === 0) return "";
    const first = days[0].day;
    switch (mode) {
        case "day":
            return `${dayLabelOf(first, locale).weekday}, ${rangeLabelOf(first, first, locale)}`;
        case "month":
        case "agenda":
            // the middle day always lies in the month, also in a month grid with days of other months
            return monthLabelOf(days[Math.floor(days.length / 2)].day, locale);
        case "week":
        case "workWeek":
            return rangeLabelOf(first, days[days.length - 1].day, locale);
    }
}
