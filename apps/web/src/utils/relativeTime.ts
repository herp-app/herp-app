import { format as formatDate } from 'date-fns';
import { DEFAULT_DATE_TIME_FORMAT, withSeconds } from "./dateFormats";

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
 * Exact timestamp shown on hover next to a relative date — the relative text
 * trades precision for readability, so keep the full timestamp one tooltip
 * away. `dateTimeFormat` is the translated display format (see
 * `useDateTimeFormat`); seconds are appended when it stops at minutes. Shared
 * by the ToggleableDate component (date display widget and timeline) so the hover detail
 * is identical. Falls back to ISO if formatting throws.
 */
export function absoluteTimestamp(date: Date, dateTimeFormat: string = DEFAULT_DATE_TIME_FORMAT): string {
    try { return formatDate(date, withSeconds(dateTimeFormat)); }
    catch { return date.toISOString(); }
}
