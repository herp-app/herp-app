import type { Day } from "herp-times";
import { formatInZone } from "herp-times";

/**
 * @file The texts of the days of a time view (planner, calendar): the weekday and the date in a day
 * header, and the range of the window in the toolbar. A day of such a view is a calendar day without
 * a zone, so it is formatted at UTC midnight in UTC, and no zone of the process or the browser moves
 * it. The locale is the one of the browser, like the other locale dates of the web (relativeTime.ts).
 * No React here.
 */

/** The locale the browser formats dates in. */
export function browserLocale(): string {
    return new Intl.DateTimeFormat().resolvedOptions().locale;
}

function format(day: Day, locale: string, options: Intl.DateTimeFormatOptions): string {
    return formatInZone(`${day}T00:00:00.000Z`, "UTC", locale, options);
}

/** The short weekday and the day and month of a day, e.g. { weekday: "Mo", date: "23.11." }. */
export function dayLabelOf(day: Day, locale: string): { weekday: string; date: string } {
    return {
        weekday: format(day, locale, { weekday: "short" }),
        date: format(day, locale, { day: "2-digit", month: "2-digit" }),
    };
}

/** The first and the last shown day with the year, one date when both are the same. */
export function rangeLabelOf(first: Day, last: Day, locale: string): string {
    const options: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" };
    const from = format(first, locale, options);
    return first === last ? from : `${from} – ${format(last, locale, options)}`;
}
