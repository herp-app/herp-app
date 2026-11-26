import { CalendarDate, fromAbsolute, toZoned, type ZonedDateTime } from "@internationalized/date";
import { assertTimeZone } from "./zone.js";

/**
 * @file Calendar days in a zone. A day is the text "YYYY-MM-DD" (a floating day, no zone).
 * todayIn gives the day of a moment in a zone, dayBounds gives the moments where a day starts and
 * ends in a zone. A day can have 23 or 25 hours when the zone changes its offset.
 */

/** A calendar day as "YYYY-MM-DD", for example "2026-11-24". */
export type Day = string;

/** The moments of a day in a zone. start is the first moment of the day, end is the start of the next day (exclusive). */
export interface DayBounds {
    start: Date;
    end: Date;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The largest distance from 1970 in milliseconds that a Date can hold, in both directions. */
const MAX_EPOCH_MS = 8.64e15;

/** True when the value is epoch milliseconds that a Date can hold. NaN and Infinity are false. */
export function isEpochMs(value: unknown): value is number {
    return typeof value === "number" && Math.abs(value) <= MAX_EPOCH_MS;
}

/** Pads a number with zeros on the left. */
export function pad(value: number, length: number): string {
    return String(value).padStart(length, "0");
}

/** Builds the calendar date or returns undefined when it does not exist (like 2026-02-30). */
export function calendarDateOf(year: number, month: number, day: number): CalendarDate | undefined {
    if (year < 1 || month < 1 || month > 12 || day < 1) {
        return undefined;
    }
    // CalendarDate moves a day that is too big to the last day of the month, so compare after
    const date = new CalendarDate(year, month, day);
    return date.year === year && date.month === month && date.day === day ? date : undefined;
}

/** Reads a day "YYYY-MM-DD", throws on anything else. */
export function parseDay(day: string): CalendarDate {
    const match = typeof day === "string" ? DAY.exec(day) : null;
    const date = match ? calendarDateOf(Number(match[1]), Number(match[2]), Number(match[3])) : undefined;
    if (!date) {
        throw new RangeError(`herp-times: invalid day ${JSON.stringify(day)}, expected "YYYY-MM-DD"`);
    }
    return date;
}

/** The day "YYYY-MM-DD" of a date. */
export function formatDay(date: ZonedDateTime | CalendarDate): Day {
    return `${pad(date.year, 4)}-${pad(date.month, 2)}-${pad(date.day, 2)}`;
}

/** The date and time of a moment in the zone. Throws for a moment outside the years 1 to 9999. */
export function zonedAt(ms: number, zone: string): ZonedDateTime {
    const date = fromAbsolute(ms, zone);
    // the library sets a year above 9999 to 9999, so going back shows it
    if (date.era === "BC" || (date.year === 9999 && date.toDate().getTime() !== ms)) {
        throw new RangeError(`herp-times: the moment ${new Date(ms).toISOString()} is out of the years 1 to 9999`);
    }
    return date;
}

/** The calendar day in the zone at the moment now (epoch milliseconds, default is the clock). */
export function todayIn(zone: string, now: number = Date.now()): Day {
    assertTimeZone(zone);
    if (!isEpochMs(now)) {
        throw new RangeError(`herp-times: invalid moment ${String(now)}`);
    }
    return formatDay(zonedAt(now, zone));
}

/** The first moment of the day in the zone and the first moment of the next day. */
export function dayBounds(day: Day, zone: string): DayBounds {
    assertTimeZone(zone);
    const date = parseDay(day);
    const next = date.add({ days: 1 });
    // the library keeps 9999-12-31 when it adds a day, so this day has no end
    if (next.compare(date) <= 0) {
        throw new RangeError(`herp-times: the day ${day} has no end, it is out of the years 1 to 9999`);
    }
    // a midnight that does not exist moves forward and a double midnight gives the first one ("compatible")
    const start = toZoned(date, zone, "compatible").toDate();
    const end = toZoned(next, zone, "compatible").toDate();
    return { start, end };
}
