import { toInstant, toLocal } from "./convert.js";
import { deriveDateRange, validateDateRange, type DateRangeValue } from "./dateRange.js";
import { assertTimeZone } from "./zone.js";

/**
 * @file The occurrences of a dateRange value in a window (plan §5.3). A calendar asks for the
 * occurrences of each record and places them in the display zone. A timed value keeps its moments
 * from its own zone, its local texts move to the display zone. An all-day value stays on its days
 * in every display zone, its moments are the day starts in the display zone. Stage F has no
 * recurrence, so there is at most one occurrence. Stage G adds the rule and then fills recurrenceId.
 */

/** A window of moments. end is exclusive. */
export interface OccurrenceWindow {
    start: Date;
    end: Date;
}

/** One occurrence of a dateRange value, ready for a calendar in the display zone. */
export interface DateRangeOccurrence {
    /** The real start as a moment. */
    start: Date;
    /** The real end as a moment (exclusive). It is the same as start for a zero length range. */
    end: Date;
    /** Timed: the start as local time in the display zone. All-day: the stored first day. */
    startLocal: string;
    /** Timed: the end as local time in the display zone. All-day: the stored exclusive day after. */
    endLocal: string;
    allDay: boolean;
    /** The original start of an occurrence in a series (stage G). Missing without a rule. */
    recurrenceId?: string;
}

/** The epoch milliseconds of a window edge. Throws when it is no valid Date. */
function epochMsOf(edge: Date): number {
    const ms = edge instanceof Date ? edge.getTime() : Number.NaN;
    if (Number.isNaN(ms)) {
        throw new RangeError("herp-times: invalid window, expected a start and an end as valid Date");
    }
    return ms;
}

/** True when the occurrence overlaps the window. A zero length occurrence counts when it sits in the window. */
function overlaps(start: number, end: number, window: { start: number; end: number }): boolean {
    if (start === end) {
        return window.start <= start && start < window.end;
    }
    return start < window.end && end > window.start;
}

/**
 * The occurrences of the value that overlap the window, at most one without a rule. A timed value
 * without a zone uses the display zone. An invalid value gives an empty list, so one bad record
 * does not break a calendar. Throws on an invalid display zone or a window with an invalid Date.
 */
export function occurrencesInWindow(value: DateRangeValue, window: OccurrenceWindow, displayZone: string): DateRangeOccurrence[] {
    assertTimeZone(displayZone);
    const bounds = { start: epochMsOf(window.start), end: epochMsOf(window.end) };
    if (validateDateRange(value, displayZone).length > 0) {
        return [];
    }
    // validateDateRange made sure the texts are there and valid
    const startLocal = value.startLocal as string;
    const endLocal = value.endLocal as string;
    if (value.allDay === true) {
        // the first moment of each day in the display zone, like dayBounds(day).start
        const start = toInstant(`${startLocal}T00:00`, displayZone);
        const end = toInstant(`${endLocal}T00:00`, displayZone);
        if (!overlaps(start.getTime(), end.getTime(), bounds)) {
            return [];
        }
        return [{ start, end, startLocal, endLocal, allDay: true }];
    }
    // deriveDateRange takes the own zone of the value, else the display zone, and keeps the end not before the start
    const { start, end } = deriveDateRange(value, displayZone);
    if (!overlaps(start.getTime(), end.getTime(), bounds)) {
        return [];
    }
    return [{ start, end, startLocal: toLocal(start, displayZone), endLocal: toLocal(end, displayZone), allDay: false }];
}
