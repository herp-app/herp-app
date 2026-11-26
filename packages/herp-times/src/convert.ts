import { CalendarDateTime, toZoned } from "@internationalized/date";
import { assertTimeZone } from "./zone.js";
import { calendarDateOf, formatDay, isEpochMs, pad, zonedAt } from "./day.js";

/**
 * @file Conversion between local time in a zone and a moment (instant). Local time is the text
 * of dateRange startLocal, "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss". A moment comes in as a
 * Date, epoch milliseconds or ISO text with Z or an offset, and goes out as a Date. At a time
 * change the rules of RFC 5545 apply. A local time in the gap moves forward by the gap, a local
 * time that exists twice gives the first moment. minutesOfDay reads the wall clock of a local time,
 * a calendar view uses it to place an entry in the day.
 */

/** A local time as "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss", without zone or offset. */
export type LocalDateTime = string;

/** A moment as Date, epoch milliseconds or ISO text with Z or an offset. */
export type InstantInput = Date | number | string;

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;

/** ISO text with a time and Z or an offset. Text without an offset would be read in the process zone. */
const ISO_INSTANT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/** The milliseconds of strict ISO text, or NaN. Date.parse alone rolls 2026-02-30 over to March, so the day and time are checked first. */
function parseIsoInstant(text: string): number {
    const match = ISO_INSTANT.exec(text);
    if (!match) {
        return Number.NaN;
    }
    const date = calendarDateOf(Number(match[1]), Number(match[2]), Number(match[3]));
    const [hour, minute, second] = [Number(match[4]), Number(match[5]), Number(match[6] ?? "0")];
    if (!date || hour > 23 || minute > 59 || second > 59) {
        return Number.NaN;
    }
    return Date.parse(text);
}

/** The epoch milliseconds of a moment. Throws on an invalid Date, a number outside the range of Date or text that is not strict ISO with an offset. */
export function toEpochMs(instant: InstantInput): number {
    let ms = Number.NaN;
    if (instant instanceof Date) {
        ms = instant.getTime();
    } else if (typeof instant === "number") {
        ms = instant;
    } else if (typeof instant === "string") {
        ms = parseIsoInstant(instant);
    }
    if (!isEpochMs(ms)) {
        throw new RangeError(`herp-times: invalid moment ${JSON.stringify(instant) ?? String(instant)}, expected a Date, epoch milliseconds or ISO text with Z or an offset`);
    }
    return ms;
}

/** Reads a local time, throws on anything else. */
function parseLocal(local: LocalDateTime): CalendarDateTime {
    const match = typeof local === "string" ? LOCAL.exec(local) : null;
    if (match) {
        const [hour, minute, second] = [Number(match[4]), Number(match[5]), Number(match[6] ?? "0")];
        const date = calendarDateOf(Number(match[1]), Number(match[2]), Number(match[3]));
        if (date && hour < 24 && minute < 60 && second < 60) {
            return new CalendarDateTime(date.year, date.month, date.day, hour, minute, second);
        }
    }
    throw new RangeError(`herp-times: invalid local time ${JSON.stringify(local)}, expected "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss"`);
}

/** The moment of a local time in the zone. A gap time moves forward, a double time gives the first moment. */
export function toInstant(local: LocalDateTime, zone: string): Date {
    assertTimeZone(zone);
    return toZoned(parseLocal(local), zone, "compatible").toDate();
}

/** The local time of a moment in the zone. Seconds only when they are not zero, milliseconds are cut off. */
export function toLocal(instant: InstantInput, zone: string): LocalDateTime {
    assertTimeZone(zone);
    const date = zonedAt(toEpochMs(instant), zone);
    const time = `${pad(date.hour, 2)}:${pad(date.minute, 2)}`;
    return `${formatDay(date)}T${date.second === 0 ? time : `${time}:${pad(date.second, 2)}`}`;
}

/**
 * The wall clock minutes since the local midnight of a local time, seconds as a part of a minute
 * (13:45:30 gives 825.5). No zone, so on a time change day 03:00 is still 180.
 */
export function minutesOfDay(local: LocalDateTime): number {
    const time = parseLocal(local);
    return time.hour * 60 + time.minute + time.second / 60;
}
