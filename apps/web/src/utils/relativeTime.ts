import { formatInZone } from "herp-times";
import { DEFAULT_DATE_TIME_FORMAT, withSeconds } from "./dateFormats";

/**
 * @file Texts of a moment: the relative distance ("5 minutes ago") and the exact timestamp. The
 * timestamp is always shown in the display zone (see useDisplayTimeZone), never in the zone of
 * the browser.
 */

/** The locale of the date-fns patterns. date-fns was called without a locale, so names stay English. */
const PATTERN_LOCALE = "en-US";

/**
 * Pick a human unit + count and ONE translatable template per unit (always the
 * plural form, e.g. `$count minutes ago`). Singular/plural is handled IN the
 * translation via the `{{d(...)}}` plural selector on `$count`, e.g.
 * `$count minutes ago` → `vor $count {{d($count = 1 >> Minute; >> Minuten)}}` —
 * so callers stay count-agnostic. Shared by the ToggleableDate component (date display widget
 * and timeline) so relative dates phrase (and localize) identically.
 */
export function relativeParts(date: Date): { template: string; count: number } {
    const diffMs = Date.now() - date.getTime();
    const future = diffMs < 0;
    const sec = Math.abs(diffMs) / 1000;
    if (sec < 45) return { template: 'just now', count: 0 };

    let count: number;
    let unit: string;
    if (sec / 60 < 60) { count = Math.max(1, Math.round(sec / 60)); unit = 'minute'; }
    else if (sec / 3600 < 24) { count = Math.round(sec / 3600); unit = 'hour'; }
    else if (sec / 86400 < 30) { count = Math.round(sec / 86400); unit = 'day'; }
    else if (sec / 2592000 < 12) { count = Math.round(sec / 2592000); unit = 'month'; }
    else { count = Math.round(sec / 31536000); unit = 'year'; }

    const template = future ? `in $count ${unit}s` : `$count ${unit}s ago`;
    return { template, count };
}

/**
 * A moment as text in the zone, with a date-fns pattern (the token subset of formatInZone). When
 * the pattern is bad, it falls back to `fallbackPattern` in the same zone.
 */
export function formatTimestamp(date: Date, zone: string, pattern: string, fallbackPattern: string = DEFAULT_DATE_TIME_FORMAT): string {
    try { return formatInZone(date, zone, PATTERN_LOCALE, pattern); }
    catch { return formatInZone(date, zone, PATTERN_LOCALE, fallbackPattern); }
}

/**
 * Exact timestamp shown on hover next to a relative date, in the display zone `zone`. The
 * relative text trades precision for readability, so keep the full timestamp one tooltip away.
 * `dateTimeFormat` is the translated display format (see `useDateTimeFormat`). Seconds are added
 * when it stops at minutes. A bad format falls back to the default format in the zone. Shared by
 * the ToggleableDate component (date display widget and timeline) so the hover detail is identical.
 */
export function absoluteTimestamp(date: Date, zone: string, dateTimeFormat: string = DEFAULT_DATE_TIME_FORMAT): string {
    return formatTimestamp(date, zone, withSeconds(dateTimeFormat), withSeconds(DEFAULT_DATE_TIME_FORMAT));
}

/** The parts `toLocaleString()` shows when it gets no options. */
const LOCALE_TIMESTAMP_PARTS: Intl.DateTimeFormatOptions = {
    year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
};

/**
 * A moment as text in the zone, with the look of `toLocaleString()`: the browser locale, date and
 * time. A text needs Z or an offset. A value that is no moment comes back as it is.
 */
export function localeTimestamp(value: Date | string | number, zone: string): string {
    const locale = new Intl.DateTimeFormat().resolvedOptions().locale;
    try { return formatInZone(value, zone, locale, LOCALE_TIMESTAMP_PARTS); }
    catch { return String(value); }
}
