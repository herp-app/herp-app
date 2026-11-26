import { DateFormatter, type ZonedDateTime } from "@internationalized/date";
import { toEpochMs, toInstant, type InstantInput } from "./convert.js";
import { deriveDateRange, type DateRangeValue } from "./dateRange.js";
import { addDays, pad, zonedAt } from "./day.js";
import { assertTimeZone } from "./zone.js";

/**
 * @file formatInZone shows an instant as text in a given zone. A pattern string uses a small
 * subset of the date-fns tokens that herp uses (for example "dd.MM.yyyy HH:mm"), so the look of
 * today stays the same. The numbers come from the date parts of the instant in the zone, the
 * month and weekday names and AM/PM come from Intl with the locale and the zone. An Intl options
 * object goes to Intl with the zone set. The process zone is never read.
 * formatRangeInZone shows a dateRange value or two moments the same way. Without a pattern Intl
 * shortens the range by locale, with a pattern both ends are joined with a dash. An all-day value
 * shows its days with the end inclusive and is never converted into a zone.
 */

/** One part of the instant, read from Intl in the locale and the zone (a month name, a weekday or AM/PM). */
function namePart(ms: number, zone: string, locale: string, type: "month" | "weekday" | "dayPeriod", options: Intl.DateTimeFormatOptions): string {
    const parts = new DateFormatter(locale, { ...options, timeZone: zone }).formatToParts(new Date(ms));
    const part = parts.find((candidate) => candidate.type === type);
    if (!part) {
        throw new RangeError(`herp-times: Intl gives no ${type} for the locale "${locale}"`);
    }
    return part.value;
}

/** The offset of the zone at this instant as +01:00. With zAsZ an offset of zero becomes "Z". */
function offsetText(offsetMs: number, zAsZ: boolean): string {
    if (offsetMs === 0 && zAsZ) {
        return "Z";
    }
    // cut off the seconds of an old local mean time like date-fns does
    const totalMinutes = Math.trunc(Math.abs(offsetMs) / 60000);
    const sign = offsetMs < 0 ? "-" : "+";
    return `${sign}${pad(Math.floor(totalMinutes / 60), 2)}:${pad(totalMinutes % 60, 2)}`;
}

/** The text of one token. Throws on a token that is not in the supported set. */
function formatToken(token: string, date: ZonedDateTime, ms: number, zone: string, locale: string): string {
    switch (token) {
        case "y": return String(date.year);
        case "yy": return pad(date.year % 100, 2);
        case "yyyy": return pad(date.year, 4);
        case "M": return String(date.month);
        case "MM": return pad(date.month, 2);
        // With a day in the options Intl gives the month in the form used inside a date, like date-fns does.
        case "MMM": return namePart(ms, zone, locale, "month", { day: "numeric", month: "short" });
        case "MMMM": return namePart(ms, zone, locale, "month", { day: "numeric", month: "long" });
        case "d": return String(date.day);
        case "dd": return pad(date.day, 2);
        case "H": return String(date.hour);
        case "HH": return pad(date.hour, 2);
        case "h": return String(date.hour % 12 || 12);
        case "hh": return pad(date.hour % 12 || 12, 2);
        case "m": return String(date.minute);
        case "mm": return pad(date.minute, 2);
        case "s": return String(date.second);
        case "ss": return pad(date.second, 2);
        case "S": return String(Math.floor(date.millisecond / 100));
        case "SS": return pad(Math.floor(date.millisecond / 10), 2);
        case "SSS": return pad(date.millisecond, 3);
        case "a": return namePart(ms, zone, locale, "dayPeriod", { hour: "numeric", hour12: true });
        case "E":
        case "EE":
        case "EEE": return namePart(ms, zone, locale, "weekday", { weekday: "short" });
        case "EEEE": return namePart(ms, zone, locale, "weekday", { weekday: "long" });
        case "xxx": return offsetText(date.offset, false);
        case "XXX": return offsetText(date.offset, true);
        default: throw new RangeError(`herp-times: the token "${token}" is not supported`);
    }
}

/** Formats with a date-fns like pattern. Letters are tokens, text in single quotes stays, '' is one quote. */
function formatPattern(date: ZonedDateTime, ms: number, zone: string, locale: string, pattern: string): string {
    let result = "";
    let index = 0;
    while (index < pattern.length) {
        const char = pattern[index];
        if (char === "'") {
            if (pattern[index + 1] === "'") {
                result += "'";
                index += 2;
                continue;
            }
            // Quoted text runs to the next single quote. Inside it '' is one quote. A missing end quote ends at the end.
            index += 1;
            while (index < pattern.length) {
                if (pattern[index] === "'") {
                    if (pattern[index + 1] === "'") {
                        result += "'";
                        index += 2;
                        continue;
                    }
                    index += 1;
                    break;
                }
                result += pattern[index];
                index += 1;
            }
            continue;
        }
        if (/[a-zA-Z]/.test(char)) {
            let end = index + 1;
            while (pattern[end] === char) {
                end += 1;
            }
            result += formatToken(pattern.slice(index, end), date, ms, zone, locale);
            index = end;
            continue;
        }
        result += char;
        index += 1;
    }
    return result;
}

/**
 * Formats an instant as text in a zone. The pattern is a date-fns compatible subset (y yy yyyy,
 * M MM MMM MMMM, d dd, H HH h hh, m mm, s ss, S SS SSS, a, E EE EEE EEEE, xxx XXX, quoted text)
 * and throws on any other letter. An Intl options object goes to Intl, its timeZone is replaced by
 * the zone. A string instant must be strict ISO text with Z or an offset. Throws a RangeError on a
 * bad instant or zone and for a moment outside the years 1 to 9999.
 */
export function formatInZone(
    instant: InstantInput,
    zone: string,
    locale: string,
    patternOrOptions: string | Intl.DateTimeFormatOptions,
): string {
    // a missing zone would make Intl use the process zone
    assertTimeZone(zone);
    const ms = toEpochMs(instant);
    // both ways share the rule of the years 1 to 9999
    const date = zonedAt(ms, zone);
    if (typeof patternOrOptions === "string") {
        return formatPattern(date, ms, zone, locale, patternOrOptions);
    }
    return new DateFormatter(locale, { ...patternOrOptions, timeZone: zone }).format(new Date(ms));
}

/** Two moments, for example the start and end fields of a calendar source. */
export interface InstantRange {
    start: InstantInput;
    end: InstantInput;
}

/** The dash between both ends of a range with a pattern. */
const RANGE_DASH = " \u2013 ";

/** True when the range has local times, so it is a dateRange value and not two moments. */
function isLocalRange(range: DateRangeValue | InstantRange): range is DateRangeValue {
    return typeof (range as DateRangeValue).startLocal === "string";
}

/** True when a valid timed local time has seconds that are not "00". */
function hasLocalSeconds(local: string): boolean {
    const match = /T\d{2}:\d{2}:(\d{2})$/.exec(local);
    return !!match && match[1] !== "00";
}

/**
 * Formats a range as text in the display zone. range is a dateRange value (local times, read in
 * its own zone or else in the display zone) or two moments. Without a pattern Intl formatRange
 * shortens the range by locale (one day shows the date once), with dateStyle "medium" and
 * timeStyle "short" ("medium" when a local time of the value, or a moment in the display zone,
 * has seconds that are not zero). Intl options replace these. With a
 * date-fns pattern of formatInZone the ends are joined as "a – b". An all-day value shows its days
 * with the end inclusive, one day once, and is never converted. Throws a RangeError on an invalid
 * value, zone or pattern.
 */
export function formatRangeInZone(
    range: DateRangeValue | InstantRange,
    zone: string,
    locale: string,
    patternOrOptions?: string | Intl.DateTimeFormatOptions,
): string {
    assertTimeZone(zone);
    let startMs: number;
    let endMs: number;
    // an all-day value is formatted at UTC midnight in UTC, so its days stay as they are
    let formatZone = zone;
    let allDay = false;
    // the seconds of a dateRange value come from its local times, an old zone offset with seconds must not add them
    let localSeconds: boolean | undefined;
    if (isLocalRange(range)) {
        localSeconds = hasLocalSeconds(range.startLocal as string) || hasLocalSeconds(range.endLocal as string);
        const derived = deriveDateRange(range, zone);
        startMs = derived.start.getTime();
        endMs = derived.end.getTime();
        if (range.allDay === true) {
            allDay = true;
            formatZone = "UTC";
            endMs = toInstant(`${addDays(range.endLocal as string, -1)}T00:00`, "UTC").getTime();
        }
    } else {
        startMs = toEpochMs(range.start);
        endMs = toEpochMs(range.end);
    }
    if (typeof patternOrOptions === "string") {
        const startText = formatInZone(startMs, formatZone, locale, patternOrOptions);
        if (allDay && startMs === endMs) {
            return startText;
        }
        return `${startText}${RANGE_DASH}${formatInZone(endMs, formatZone, locale, patternOrOptions)}`;
    }
    // the same rule of the years 1 to 9999 as formatInZone
    const startDate = zonedAt(startMs, formatZone);
    const endDate = zonedAt(endMs, formatZone);
    // two moments show seconds when they have whole seconds in the display zone, milliseconds do not count
    const hasSeconds = localSeconds ?? (startDate.second !== 0 || endDate.second !== 0);
    const defaults: Intl.DateTimeFormatOptions = allDay
        ? { dateStyle: "medium" }
        : { dateStyle: "medium", timeStyle: hasSeconds ? "medium" : "short" };
    const options = patternOrOptions ?? defaults;
    return new DateFormatter(locale, { ...options, timeZone: formatZone }).formatRange(new Date(startMs), new Date(endMs));
}
