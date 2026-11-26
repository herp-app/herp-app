import {
    PLANNER_DEFAULT_FIRST_DAY_OF_WEEK,
    PLANNER_DEFAULT_WEEKS,
    PLANNER_MAX_WEEKS,
    type IViewPlannerRange,
} from "herp-types";
import { addDays, dayBounds, dayOfWeek, startOfWeek, type Day } from "herp-times";

/**
 * @file The days a planner shows. The window starts on the first day of a week and covers whole
 * weeks. Hidden weekend days stay in the window (they still load), they are only not shown. Today
 * and the past come from a day the caller gives, the planner takes it from todayIn in the tenant
 * zone. All of this is plain day math from herp-times, so no zone of the process or the browser
 * changes a day. No React here.
 */

/** A day as the planner shows it. */
export interface IPlannerDay {
    day: Day;
    /** The ISO weekday, Monday 1 to Sunday 7. */
    weekday: number;
    isToday: boolean;
    /** The day lies before today. A drop on it is still allowed. */
    isPast: boolean;
    /** The first shown day of a week. The planner draws a week border before it. */
    startsWeek: boolean;
}

/** The window of a planner. */
export interface IPlannerWindowDays {
    /** The first day of the window, always the first day of a week. */
    firstDay: Day;
    /** The day after the last day of the window. Hidden weekend days lie inside. */
    endDay: Day;
    /** The shown days in order. */
    days: Array<IPlannerDay>;
}

const SATURDAY = 6;
const SUNDAY = 7;

/** The weeks of the window, whole weeks from 1 to PLANNER_MAX_WEEKS, PLANNER_DEFAULT_WEEKS without a usable number. */
export function plannerWeeksOf(range: IViewPlannerRange | undefined): number {
    const weeks = Math.floor(range?.weeks ?? Number.NaN);
    if (Number.isNaN(weeks) || weeks < 1) return PLANNER_DEFAULT_WEEKS;
    return Math.min(weeks, PLANNER_MAX_WEEKS);
}

/** The ISO weekday a week starts on, Monday when the view sets no ISO weekday. */
export function plannerFirstDayOfWeekOf(range: IViewPlannerRange | undefined): number {
    const first = range?.firstDayOfWeek;
    return Number.isInteger(first) && first !== undefined && first >= 1 && first <= SUNDAY
        ? first
        : PLANNER_DEFAULT_FIRST_DAY_OF_WEEK;
}

/**
 * The window that holds the start day. It starts on the first day of the week of `start`, so a
 * stored start from another week setting or a date jump still gives whole weeks.
 */
export function plannerDaysOf(start: Day, range: IViewPlannerRange | undefined, today: Day): IPlannerWindowDays {
    const firstDayOfWeek = plannerFirstDayOfWeekOf(range);
    const weeks = plannerWeeksOf(range);
    const firstDay = startOfWeek(start, firstDayOfWeek);
    const days: Array<IPlannerDay> = [];
    for (let week = 0; week < weeks; week++) {
        let weekShown = false;
        for (let offset = 0; offset < 7; offset++) {
            const day = addDays(firstDay, week * 7 + offset);
            const weekday = dayOfWeek(day);
            if (range?.hideWeekends && (weekday === SATURDAY || weekday === SUNDAY)) continue;
            // the days are "YYYY-MM-DD", so the text order is the day order
            days.push({ day, weekday, isToday: day === today, isPast: day < today, startsWeek: !weekShown });
            weekShown = true;
        }
    }
    return { firstDay, endDay: addDays(firstDay, weeks * 7), days };
}

/**
 * The milliseconds from `now` until the day after `today` starts in the zone, at least 0. The
 * planner waits this long and then takes a new today.
 */
export function millisUntilDayEnd(today: Day, zone: string, now: number = Date.now()): number {
    return Math.max(0, dayBounds(today, zone).end.getTime() - now);
}
