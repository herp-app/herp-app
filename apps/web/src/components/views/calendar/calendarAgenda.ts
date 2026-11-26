import type { Day } from "herp-times";
import { compareOccurrences, daySpanOf } from "./calendarMonth";
import type { ICalendarOccurrence } from "./calendarTypes";

/**
 * @file The agenda of the calendar (plan 5.4 "Agenda"): a list of the shown days that have entries.
 * An entry is listed on every shown day it touches, with marks when it began on an earlier day or
 * goes on after the day. Background entries are not listed. The days may skip hidden weekends, those
 * days are never listed. Only the local texts in the display zone are read, never with the zone of
 * the process. No React here.
 */

/** One entry of an agenda day. */
export interface ICalendarAgendaEntry {
    occurrence: ICalendarOccurrence;
    /** The entry began on an earlier day / goes on after this day. */
    continuesBefore: boolean;
    continuesAfter: boolean;
}

/** One day of the agenda with its entries. */
export interface ICalendarAgendaDay {
    day: Day;
    /** All-day entries first (by start, then longer first), then timed entries by start. */
    entries: ICalendarAgendaEntry[];
}

/** The shown days (in order) that have at least one non-background entry; an entry is listed on every shown day it touches. */
export function agendaDaysOf(days: ReadonlyArray<Day>, occurrences: ReadonlyArray<ICalendarOccurrence>): ICalendarAgendaDay[] {
    const shown = occurrences
        .filter((occurrence) => !occurrence.background)
        .sort(compareOccurrences)
        .map((occurrence) => ({ occurrence, span: daySpanOf(occurrence) }));
    const result: ICalendarAgendaDay[] = [];
    for (const day of days) {
        // the days are "YYYY-MM-DD", so the text order is the day order
        const entries = shown
            .filter(({ span }) => day >= span.firstDay && day <= span.lastDay)
            .map(({ occurrence, span }) => ({
                occurrence,
                continuesBefore: day !== span.firstDay,
                continuesAfter: day !== span.lastDay,
            }));
        if (entries.length > 0) result.push({ day, entries });
    }
    return result;
}
