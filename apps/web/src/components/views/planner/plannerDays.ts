import {
    PLANNER_DEFAULT_FIRST_DAY_OF_WEEK,
    PLANNER_DEFAULT_WEEKS,
    PLANNER_MAX_WEEKS,
    type IViewPlannerRange,
} from "herp-types";
import { addDays, startOfWeek, type Day } from "herp-times";
import { isoWeekdayOr, windowDaysOf, type IViewDay } from "../time/viewDays";

/**
 * @file The days a planner shows. The window starts on the first day of a week and covers whole
 * weeks. Hidden weekend days stay in the window (they still load), they are only not shown. Today
 * and the past come from a day the caller gives, the planner takes it from todayIn in the tenant
 * zone. The day math is the shared one of the time views (../time/viewDays.ts). No React here.
 */

/** A day as the planner shows it. */
export type IPlannerDay = IViewDay;

/** The window of a planner. */
export interface IPlannerWindowDays {
    /** The first day of the window, always the first day of a week. */
    firstDay: Day;
    /** The day after the last day of the window. Hidden weekend days lie inside. */
    endDay: Day;
    /** The shown days in order. */
    days: Array<IPlannerDay>;
}

/** The weeks of the window, whole weeks from 1 to PLANNER_MAX_WEEKS, PLANNER_DEFAULT_WEEKS without a usable number. */
export function plannerWeeksOf(range: IViewPlannerRange | undefined): number {
    const weeks = Math.floor(range?.weeks ?? Number.NaN);
    if (Number.isNaN(weeks) || weeks < 1) return PLANNER_DEFAULT_WEEKS;
    return Math.min(weeks, PLANNER_MAX_WEEKS);
}

/** The ISO weekday a week starts on, Monday when the view sets no ISO weekday. */
export function plannerFirstDayOfWeekOf(range: IViewPlannerRange | undefined): number {
    return isoWeekdayOr(range?.firstDayOfWeek, PLANNER_DEFAULT_FIRST_DAY_OF_WEEK);
}

/**
 * The window that holds the start day. It starts on the first day of the week of `start`, so a
 * stored start from another week setting or a date jump still gives whole weeks.
 */
export function plannerDaysOf(start: Day, range: IViewPlannerRange | undefined, today: Day): IPlannerWindowDays {
    const firstDayOfWeek = plannerFirstDayOfWeekOf(range);
    const weeks = plannerWeeksOf(range);
    const firstDay = startOfWeek(start, firstDayOfWeek);
    const days = windowDaysOf(firstDay, weeks * 7, today, !!range?.hideWeekends);
    return { firstDay, endDay: addDays(firstDay, weeks * 7), days };
}

