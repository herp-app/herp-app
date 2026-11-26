import { minutesOfDay, toLocal, type Day } from "herp-times";
import { CALENDAR_MIN_SEGMENT_MINUTES } from "./calendarOverlap";

/**
 * @file The pixel and minute math of the week and day grid (plan 5.4). The grid is 24 wall clock
 * hours high (decision 12, also on days of a time change). The height of an hour is chosen so that
 * dayStartHour to dayEndHour fill the view (decision 2), with a minimum so short entries stay
 * readable. Minutes are wall minutes since local midnight, 0 to 1440. The current time comes from
 * the display zone that the caller passes in, never from the zone of the browser. No React here.
 */

const MINUTES_PER_DAY = 1440;
const MS_PER_MINUTE = 60000;

/** Keeps a minute inside one day, 0 to 1440. */
function clampMinute(minute: number): number {
    return Math.min(MINUTES_PER_DAY, Math.max(0, minute));
}

/**
 * The height of one hour in pixels, so that the hours from dayStartHour to dayEndHour fill the
 * view. At least minHourHeight, also when the view has no height yet or the hours are not in order.
 */
export function hourHeightOf(viewportHeight: number, dayStartHour: number, dayEndHour: number, minHourHeight = 40): number {
    const hours = dayEndHour - dayStartHour;
    if (hours <= 0 || !(viewportHeight > 0)) return minHourHeight;
    return Math.max(minHourHeight, viewportHeight / hours);
}

/**
 * The top and the height in pixels of an entry from startMinute to endMinute. A short entry is at
 * least minMinutes high, but the box never reaches below the end of the day.
 */
export function boxOf(startMinute: number, endMinute: number, hourHeight: number, minMinutes = CALENDAR_MIN_SEGMENT_MINUTES): { top: number; height: number } {
    const end = Math.min(MINUTES_PER_DAY, Math.max(endMinute, startMinute + minMinutes));
    return { top: (startMinute / 60) * hourHeight, height: (Math.max(0, end - startMinute) / 60) * hourHeight };
}

/** The scroll position in pixels where the grid shows dayStartHour at the top. */
export function scrollTopOf(dayStartHour: number, hourHeight: number): number {
    return dayStartHour * hourHeight;
}

/** The nearest multiple of snapMinutes, inside the day. Without a step it rounds to whole minutes. */
export function snapMinute(minute: number, snapMinutes: number): number {
    const step = snapMinutes > 0 ? snapMinutes : 1;
    return clampMinute(Math.round(minute / step) * step);
}

/** The minute at offsetY pixels from the top of the grid, inside the day. */
export function minuteAt(offsetY: number, hourHeight: number): number {
    return clampMinute((offsetY / hourHeight) * 60);
}

/** The day and the wall minute of `now` in the display zone, for the line of the current time. Seconds count as a part of a minute. */
export function nowMinuteOf(now: Date, displayZone: string): { day: Day; minute: number } {
    const local = toLocal(now, displayZone);
    return { day: local.slice(0, 10), minute: minutesOfDay(local) };
}

/** The milliseconds from `now` (epoch milliseconds) until the next full minute, 1 to 60000. */
export function msUntilNextMinute(now: number): number {
    const intoMinute = ((now % MS_PER_MINUTE) + MS_PER_MINUTE) % MS_PER_MINUTE;
    return MS_PER_MINUTE - intoMinute;
}
