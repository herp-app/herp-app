import { addDays, dayBounds, dayOfWeek, type Day } from "herp-times";

/**
 * @file The days a time view shows (planner, calendar): a number of days from a first day, with the
 * ISO weekday, today, the past and the start of each week. Hidden weekend days are left out. Today
 * comes from the caller (the planner takes it in the tenant zone, the calendar in the display zone).
 * All of this is plain day math from herp-times, so no zone of the process or the browser changes a
 * day. No React here.
 */

/** A day as a time view shows it. */
export interface IViewDay {
    day: Day;
    /** The ISO weekday, Monday 1 to Sunday 7. */
    weekday: number;
    isToday: boolean;
    /** The day lies before today. */
    isPast: boolean;
    /** The first shown day of a week. The view draws a week border before it. */
    startsWeek: boolean;
}

const SATURDAY = 6;
const SUNDAY = 7;

/** The value when it is an ISO weekday (1 Monday to 7 Sunday), else the fallback. */
export function isoWeekdayOr(value: number | undefined, fallback: number): number {
    return value !== undefined && Number.isInteger(value) && value >= 1 && value <= SUNDAY ? value : fallback;
}

/**
 * The shown days of `count` days from `firstDay`. A week starts every seven days from the first day,
 * so the first day should be the start of a week. With hidden weekends the first shown day of a
 * week starts it.
 */
export function windowDaysOf(firstDay: Day, count: number, today: Day, hideWeekends = false): Array<IViewDay> {
    const days: Array<IViewDay> = [];
    let weekShown = false;
    for (let offset = 0; offset < count; offset++) {
        if (offset % 7 === 0) weekShown = false;
        const day = addDays(firstDay, offset);
        const weekday = dayOfWeek(day);
        if (hideWeekends && (weekday === SATURDAY || weekday === SUNDAY)) continue;
        // the days are "YYYY-MM-DD", so the text order is the day order
        days.push({ day, weekday, isToday: day === today, isPast: day < today, startsWeek: !weekShown });
        weekShown = true;
    }
    return days;
}

/**
 * The milliseconds from `now` until the day after `today` starts in the zone, at least 0. A view
 * waits this long and then takes a new today.
 */
export function millisUntilDayEnd(today: Day, zone: string, now: number = Date.now()): number {
    return Math.max(0, dayBounds(today, zone).end.getTime() - now);
}
