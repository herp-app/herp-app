import { CalendarDate, fromAbsolute, toZoned, type ZonedDateTime } from "@internationalized/date";
import { assertTimeZone } from "./zone.js";

/**
 * @file Calendar days in a zone. A day is the text "YYYY-MM-DD" (a floating day, no zone).
 * todayIn gives the day of a moment in a zone, dayBounds gives the moments where a day starts and
 * ends in a zone. A day can have 23 or 25 hours when the zone changes its offset.
 * addDays, dayOfWeek, daysBetween, startOfWeek, startOfMonth and addMonths are pure day math
 * without any zone, they count whole days in the proleptic Gregorian calendar of the years 1 to 9999.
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

/** Days from 1970-01-01 to the date in the proleptic Gregorian calendar (the "days from civil" method). */
function epochDayOf(year: number, month: number, day: number): number {
    // count the year from March, so the leap day is the last day of the year
    const marchYear = month <= 2 ? year - 1 : year;
    const era = Math.floor(marchYear / 400);
    const yearOfEra = marchYear - era * 400;
    const dayOfYear = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
    const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
    return era * 146097 + dayOfEra - 719468;
}

/** The day "YYYY-MM-DD" of a count of days from 1970-01-01, the way back of epochDayOf. */
function dayOfEpochDay(epochDay: number): Day {
    const shifted = epochDay + 719468;
    const era = Math.floor(shifted / 146097);
    const dayOfEra = shifted - era * 146097;
    const leapDays = Math.floor(dayOfEra / 1460) - Math.floor(dayOfEra / 36524) + Math.floor(dayOfEra / 146096);
    const yearOfEra = Math.floor((dayOfEra - leapDays) / 365);
    const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
    const monthFromMarch = Math.floor((5 * dayOfYear + 2) / 153);
    const day = dayOfYear - Math.floor((153 * monthFromMarch + 2) / 5) + 1;
    const month = monthFromMarch < 10 ? monthFromMarch + 3 : monthFromMarch - 9;
    const year = yearOfEra + era * 400 + (month <= 2 ? 1 : 0);
    return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}`;
}

/** The first and the last day that herp-times can hold, as days from 1970-01-01. */
const FIRST_EPOCH_DAY = epochDayOf(1, 1, 1);
const LAST_EPOCH_DAY = epochDayOf(9999, 12, 31);

/** Reads a day "YYYY-MM-DD" as days from 1970-01-01, throws on anything else. */
function epochDayOfDay(day: Day): number {
    const date = parseDay(day);
    return epochDayOf(date.year, date.month, date.day);
}

/** The day of a count of days from 1970-01-01, throws when it is out of the years 1 to 9999. */
function dayInRange(epochDay: number): Day {
    if (epochDay < FIRST_EPOCH_DAY || epochDay > LAST_EPOCH_DAY) {
        throw new RangeError("herp-times: the day is out of the years 1 to 9999");
    }
    return dayOfEpochDay(epochDay);
}

/** The day that is days after the day (before it when days is negative). Pure day math, a zone change day is a normal day. */
export function addDays(day: Day, days: number): Day {
    if (!Number.isSafeInteger(days)) {
        throw new RangeError(`herp-times: invalid count of days ${String(days)}, expected a whole number`);
    }
    return dayInRange(epochDayOfDay(day) + days);
}

/** The ISO weekday of the day, Monday 1 to Sunday 7. */
export function dayOfWeek(day: Day): number {
    // 1970-01-01 was a Thursday (4)
    const fromMonday = (epochDayOfDay(day) + 3) % 7;
    return (fromMonday < 0 ? fromMonday + 7 : fromMonday) + 1;
}

/** The count of days from the day from to the day to. It is negative when to is before from. */
export function daysBetween(from: Day, to: Day): number {
    return epochDayOfDay(to) - epochDayOfDay(from);
}

/**
 * The first day of the week that holds the day. firstDayOfWeek is the ISO weekday the week starts on
 * (Monday 1 to Sunday 7). 0 is also Sunday, so the 0 to 6 setting of a view works too.
 */
export function startOfWeek(day: Day, firstDayOfWeek: number): Day {
    if (!Number.isInteger(firstDayOfWeek) || firstDayOfWeek < 0 || firstDayOfWeek > 7) {
        throw new RangeError(`herp-times: invalid first day of the week ${String(firstDayOfWeek)}, expected 0 to 7`);
    }
    // 0 and 7 give the same rest, so both mean Sunday
    const back = (dayOfWeek(day) - firstDayOfWeek + 7) % 7;
    return addDays(day, -back);
}

/** The first day of the month that holds the day. */
export function startOfMonth(day: Day): Day {
    return formatDay(parseDay(day).set({ day: 1 }));
}

/**
 * The day that is months after the day (before it when months is negative). When the target month
 * is shorter, the day becomes its last day, so 2026-01-31 plus one month is 2026-02-28.
 */
export function addMonths(day: Day, months: number): Day {
    if (!Number.isSafeInteger(months)) {
        throw new RangeError(`herp-times: invalid count of months ${String(months)}, expected a whole number`);
    }
    const date = parseDay(day);
    // count the months from the year 0, so the year and the month come back with one division
    const monthIndex = date.year * 12 + (date.month - 1) + months;
    const year = Math.floor(monthIndex / 12);
    const month = monthIndex - year * 12 + 1;
    if (year < 1 || year > 9999) {
        throw new RangeError("herp-times: the day is out of the years 1 to 9999");
    }
    // CalendarDate moves a day that is too big to the last day of the month
    return formatDay(new CalendarDate(year, month, date.day));
}
