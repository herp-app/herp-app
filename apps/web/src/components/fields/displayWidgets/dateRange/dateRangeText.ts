import type { IDateRangeValue } from "herp-types";
import { canonicalTimeZone, formatRangeInZone } from "herp-times";

/**
 * @file The texts of a date range value: the range in the display zone, the range in its own
 * zone for a tooltip, and the date part of a pattern for an all-day value. Without a pattern it
 * is the locale range text of Intl, which shortens a range on the same day. With a date-fns
 * pattern it is "a – b". An all-day value never converts. A broken value shows its local texts.
 */

/** The locale of the date-fns patterns, the same as the date widget (relativeTime.ts). */
const PATTERN_LOCALE = "en-US";

/** The tokens of a time in a pattern (the token set of herp-times formatInZone). */
const TIME_TOKENS = /[HhmsSaxX]/;
/** The tokens of a date in a pattern. */
const DATE_TOKENS = /[yMdE]/;

export interface IDateRangeTextOptions {
    /** The zone the range is shown in. */
    displayZone: string;
    /** The locale of the Intl range text. */
    locale: string;
    /** A date-fns pattern for both ends. Empty or missing means the Intl range text. */
    pattern?: string;
    /** The date pattern of an all-day value when `pattern` has no date part. */
    datePattern?: string;
}

/** The value as a date range with a start, or undefined. */
function rangeOf(value: unknown): IDateRangeValue | undefined {
    if (!value || typeof value !== "object") return undefined;
    const range = value as IDateRangeValue;
    return typeof range.startLocal === "string" && range.startLocal !== "" ? range : undefined;
}

/** The pattern for this value: the date part for an all-day value. undefined means Intl. */
function patternFor(range: IDateRangeValue, options: IDateRangeTextOptions): string | undefined {
    if (!options.pattern) return undefined;
    if (range.allDay !== true) return options.pattern;
    return dateOnlyPattern(options.pattern) ?? (options.datePattern || undefined);
}

/** The range in the zone, with the pattern when it works, else with the Intl range text. */
function formatIn(range: IDateRangeValue, zone: string, options: IDateRangeTextOptions): string {
    const pattern = patternFor(range, options);
    if (pattern) {
        try { return formatRangeInZone(range, zone, PATTERN_LOCALE, pattern); }
        catch { /* a bad pattern falls back to the Intl text */ }
    }
    return formatRangeInZone(range, zone, options.locale);
}

/** The local texts of a value that cannot be formatted, so a broken value is not hidden. */
function rawText(range: IDateRangeValue): string {
    return range.endLocal ? `${range.startLocal} – ${range.endLocal}` : range.startLocal;
}

/**
 * The range in the display zone. A timed value is read in its own zone. An all-day value shows
 * its days as they are, the last day inclusive. "" for no value.
 */
export function dateRangeText(value: unknown, options: IDateRangeTextOptions): string {
    const range = rangeOf(value);
    if (!range) return "";
    try { return formatIn(range, options.displayZone, options); }
    catch { return rawText(range); }
}

/** The zone in its canonical name, or undefined when it is not valid. */
function canonical(zone: string): string | undefined {
    try { return canonicalTimeZone(zone); }
    catch { return undefined; }
}

/**
 * The range in its own zone with the zone name, like "24.11.2026, 09:00–10:30 (Europe/Berlin)".
 * Only for a timed value whose zone differs from the display zone, else undefined.
 */
export function eventZoneText(value: unknown, options: IDateRangeTextOptions): string | undefined {
    const range = rangeOf(value);
    if (!range || range.allDay === true || !range.timeZone) return undefined;
    const eventZone = canonical(range.timeZone);
    if (!eventZone || eventZone === canonical(options.displayZone)) return undefined;
    try { return `${formatIn(range, eventZone, options)} (${eventZone})`; }
    catch { return undefined; }
}

/**
 * The date part of a pattern: it is cut at the first time token, outside quoted text. Trailing
 * spaces, commas and quoted text go too. undefined when no date token is left.
 */
export function dateOnlyPattern(pattern: string): string | undefined {
    let index = 0;
    let quoted = false;
    while (index < pattern.length) {
        const char = pattern[index];
        if (char === "'") quoted = !quoted;
        else if (!quoted && TIME_TOKENS.test(char)) break;
        index += 1;
    }
    let result = pattern.slice(0, index);
    // drop what only joined the date to the time: spaces, commas and quoted words like 'at'
    let previous: string;
    do {
        previous = result;
        result = result.replace(/[\s,]+$/, "").replace(/'[^']*'$/, "");
    } while (result !== previous);
    return hasDateToken(result) ? result : undefined;
}

/** True when the pattern has a date token outside quoted text. */
function hasDateToken(pattern: string): boolean {
    return pattern.split("'").some((part, index) => index % 2 === 0 && DATE_TOKENS.test(part));
}
