import { toInstant, type LocalDateTime } from "./convert.js";
import { calendarDateOf, pad, type Day } from "./day.js";
import { assertTimeZone, isTimeZone } from "./zone.js";

/**
 * @file The rules of a dateRange value. validateDateRange lists the
 * problems of a value with a code each, so the api and the widget check the same way.
 * deriveDateRange gives the moments start, end and seriesEnd that the server stores for index,
 * sort and window queries. The local times are the truth, the moments are derived.
 * A timed value has local times "YYYY-MM-DDTHH:mm" with optional ":ss" and a zone, an all-day
 * value has days "YYYY-MM-DD" with an exclusive end and no zone (a zone is dropped).
 * canonicalTimeZone gives the spelling of a zone to store. The local seconds helpers do wall clock
 * math for the widget (move the start and keep the duration).
 */

/** The parts of a dateRange that herp-times reads. A value has no recurrence yet, so no rrule, exdate, rdate or overrides. */
export interface DateRangeValue {
    /** Timed "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss", all-day "YYYY-MM-DD". */
    startLocal?: string | null;
    /** Exclusive end in the same form as startLocal. */
    endLocal?: string | null;
    allDay?: boolean | null;
    /** IANA zone of a timed value. An all-day value has none. */
    timeZone?: string | null;
}

/** The derived moments of a dateRange. Without a rule seriesEnd is the same moment as end. */
export interface DerivedDateRange {
    start: Date;
    end: Date;
    seriesEnd: Date;
}

/** All problem codes of validateDateRange, in the order they are checked. */
export const DATE_RANGE_PROBLEM_CODES = [
    "valueInvalid",
    "allDayInvalid",
    "startMissing",
    "startInvalid",
    "endMissing",
    "endInvalid",
    "endNotAfterStart",
    "zoneMissing",
    "zoneInvalid",
] as const;

export type DateRangeProblemCode = typeof DATE_RANGE_PROBLEM_CODES[number];

/** The English text of each problem. The api and the web translate it. */
export const DATE_RANGE_PROBLEM_MESSAGES: Readonly<Record<DateRangeProblemCode, string>> = {
    valueInvalid: "The date range is not valid",
    allDayInvalid: "All day must be true or false",
    startMissing: "The start is required",
    startInvalid: "The start is not a valid date or time",
    endMissing: "The end is required",
    endInvalid: "The end is not a valid date or time",
    endNotAfterStart: "The end must be after the start",
    zoneMissing: "A time zone is required",
    zoneInvalid: "The time zone is not valid",
};

/** One problem of a dateRange value. field is the part it belongs to, it is missing when the whole value is wrong. */
export interface DateRangeProblem {
    code: DateRangeProblemCode;
    field?: "startLocal" | "endLocal" | "allDay" | "timeZone";
    message: string;
}

const LOCAL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const LOCAL_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The parts of a local time, or undefined when the text is no valid local time. */
interface LocalParts {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
}

function localParts(text: unknown): LocalParts | undefined {
    const match = typeof text === "string" ? LOCAL_TIME.exec(text) : null;
    if (!match) {
        return undefined;
    }
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const [hour, minute, second] = [Number(match[4]), Number(match[5]), Number(match[6] ?? "0")];
    if (!calendarDateOf(year, month, day) || hour > 23 || minute > 59 || second > 59) {
        return undefined;
    }
    return { year, month, day, hour, minute, second };
}

function isDay(text: unknown): text is Day {
    const match = typeof text === "string" ? LOCAL_DAY.exec(text) : null;
    return !!match && !!calendarDateOf(Number(match[1]), Number(match[2]), Number(match[3]));
}

/** A key that sorts like the local time, so "09:00" and "09:00:00" are the same. */
function sortKey(parts: LocalParts): string {
    return `${pad(parts.year, 4)}-${pad(parts.month, 2)}-${pad(parts.day, 2)}T${pad(parts.hour, 2)}:${pad(parts.minute, 2)}:${pad(parts.second, 2)}`;
}

function isMissing(value: unknown): boolean {
    return value === undefined || value === null || value === "";
}

function problem(code: DateRangeProblemCode, field?: DateRangeProblem["field"]): DateRangeProblem {
    return field ? { code, field, message: DATE_RANGE_PROBLEM_MESSAGES[code] } : { code, message: DATE_RANGE_PROBLEM_MESSAGES[code] };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The problems of a dateRange value, an empty list when it is fine. zone is used when a timed
 * value has no zone (the tenant zone on the server, the display zone in the widget). A zone of an
 * all-day value is not checked, because it is dropped. The order of start and end is checked on
 * the local times, so a range in a daylight saving gap passes.
 */
export function validateDateRange(value: unknown, zone?: string | null): DateRangeProblem[] {
    if (!isPlainObject(value)) {
        return [problem("valueInvalid")];
    }
    const problems: DateRangeProblem[] = [];
    if (!isMissing(value.allDay) && typeof value.allDay !== "boolean") {
        problems.push(problem("allDayInvalid", "allDay"));
    }
    const allDay = value.allDay === true;
    // each end gives its sort key when its form is right
    const keys: (string | undefined)[] = [];
    for (const [field, missing, invalid] of [["startLocal", "startMissing", "startInvalid"], ["endLocal", "endMissing", "endInvalid"]] as const) {
        const text = value[field];
        if (isMissing(text)) {
            problems.push(problem(missing, field));
            keys.push(undefined);
            continue;
        }
        const parts = allDay ? undefined : localParts(text);
        const key = allDay ? (isDay(text) ? text : undefined) : (parts && sortKey(parts));
        if (!key) {
            problems.push(problem(invalid, field));
        }
        keys.push(key);
    }
    const [startKey, endKey] = keys;
    if (startKey && endKey && endKey <= startKey) {
        problems.push(problem("endNotAfterStart", "endLocal"));
    }
    if (!allDay) {
        const timeZone = isMissing(value.timeZone) ? zone : value.timeZone;
        if (isMissing(timeZone)) {
            problems.push(problem("zoneMissing", "timeZone"));
        } else if (!isTimeZone(timeZone)) {
            problems.push(problem("zoneInvalid", "timeZone"));
        }
    }
    return problems;
}

/**
 * The moments of a dateRange value. A timed value uses its own zone, else the given zone, and the
 * rules of RFC 5545 at a time change. The end is never before the start, a range in the daylight
 * saving gap ends at its start. An all-day value gives UTC midnight of its days and ignores every
 * zone. seriesEnd is the end, because a value has no recurrence rule yet. Throws a RangeError
 * with the codes when the value has problems.
 */
export function deriveDateRange(value: DateRangeValue, zone?: string | null): DerivedDateRange {
    const problems = validateDateRange(value, zone);
    if (problems.length > 0) {
        throw new RangeError(`herp-times: invalid date range (${problems.map((item) => item.code).join(", ")})`);
    }
    // validateDateRange made sure the texts and the zone are there and valid
    const startLocal = value.startLocal as string;
    const endLocal = value.endLocal as string;
    if (value.allDay === true) {
        const start = toInstant(`${startLocal}T00:00`, "UTC");
        const end = toInstant(`${endLocal}T00:00`, "UTC");
        return { start, end, seriesEnd: new Date(end) };
    }
    const timeZone = (isMissing(value.timeZone) ? zone : value.timeZone) as string;
    const start = toInstant(startLocal, timeZone);
    const end = new Date(Math.max(start.getTime(), toInstant(endLocal, timeZone).getTime()));
    return { start, end, seriesEnd: new Date(end) };
}

/**
 * The canonical spelling of a zone ("utc" gives "UTC"), as Intl of this runtime knows it. Throws on
 * an invalid zone. This is the CLDR id of the runtime, not always the IANA name. It can be an old
 * alias (Node 22 and 24 give "Europe/Kiev" for "Europe/Kyiv" and "Asia/Calcutta" for
 * "Asia/Kolkata"), and another runtime (a browser) can give another id. So compare two zones only
 * through canonicalTimeZone on both sides, in the same runtime.
 */
export function canonicalTimeZone(zone: string): string {
    assertTimeZone(zone);
    return new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
}

/** The wall clock seconds of a local time, counted as if it were UTC. Throws on anything but a local time. */
function wallSeconds(local: LocalDateTime): number {
    const parts = localParts(local);
    if (!parts) {
        throw new RangeError(`herp-times: invalid local time ${JSON.stringify(local)}, expected "YYYY-MM-DDTHH:mm" or "YYYY-MM-DDTHH:mm:ss"`);
    }
    const date = new Date(0);
    // setUTCFullYear keeps the years below 100 as they are, Date.UTC would add 1900
    date.setUTCFullYear(parts.year, parts.month - 1, parts.day);
    date.setUTCHours(parts.hour, parts.minute, parts.second, 0);
    return date.getTime() / 1000;
}

/** The wall clock seconds from one local time to another. A day is always 24 hours, a time change does not count. */
export function localSecondsBetween(from: LocalDateTime, to: LocalDateTime): number {
    return wallSeconds(to) - wallSeconds(from);
}

/** The local time some wall clock seconds later (earlier when negative). Seconds only show when they are not zero. */
export function addLocalSeconds(local: LocalDateTime, seconds: number): LocalDateTime {
    if (!Number.isSafeInteger(seconds)) {
        throw new RangeError(`herp-times: invalid count of seconds ${String(seconds)}, expected a whole number`);
    }
    const date = new Date((wallSeconds(local) + seconds) * 1000);
    const year = date.getUTCFullYear();
    if (Number.isNaN(year) || year < 1 || year > 9999) {
        throw new RangeError("herp-times: the local time is out of the years 1 to 9999");
    }
    const time = `${pad(date.getUTCHours(), 2)}:${pad(date.getUTCMinutes(), 2)}`;
    const second = date.getUTCSeconds();
    return `${pad(year, 4)}-${pad(date.getUTCMonth() + 1, 2)}-${pad(date.getUTCDate(), 2)}T${second === 0 ? time : `${time}:${pad(second, 2)}`}`;
}
