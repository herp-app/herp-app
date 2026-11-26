import { addDays, daysBetween, localSecondsBetween, minutesOfDay, type Day } from "herp-times";
import type { ICalendarOccurrence, ICalendarSegment } from "./calendarTypes";

/**
 * @file Splits the occurrences of a calendar into bars and day segments. All-day entries and timed
 * entries of 24 hours and more (wall clock) become bars over the days, when they touch a shown day.
 * The other timed entries are cut into one segment per shown day. A segment uses the wall minutes of
 * the local texts in the display zone, so a day of a time change still has 1440 minutes (decision
 * 12a). The next midnight is minute 1440, never the local time "T24:00". A timed background entry
 * is never a bar: it is always cut into day segments, also with 24 hours and more (like a 36 hour
 * shift), because the component draws it as a band behind the blocks with its minutes. An all-day
 * background entry stays a bar, the grid tints those days. A hidden day (like a hidden weekend) gets
 * no segment. Only the local texts are read here, no zone. No React here.
 */

/** The result of the split. */
export interface ICalendarSplit {
    /** The entries for the bar band, in the order of the occurrences. */
    bars: ICalendarOccurrence[];
    /** The segments of each shown day, in the order of the occurrences. Every shown day has a list. */
    segments: Record<Day, ICalendarSegment[]>;
}

const DAY_SECONDS = 24 * 60 * 60;
const DAY_MINUTES = 24 * 60;

/** The first day and the last day (inclusive) an entry covers in local days. */
interface IDaySpan {
    firstDay: Day;
    lastDay: Day;
}

/** The days of an all-day entry. The end is the day after the last day, an entry has at least one day. */
function allDaySpan(occurrence: ICalendarOccurrence): IDaySpan {
    const firstDay = occurrence.startLocal.slice(0, 10);
    const endDay = occurrence.endLocal.slice(0, 10);
    return { firstDay, lastDay: daysBetween(firstDay, endDay) > 0 ? addDays(endDay, -1) : firstDay };
}

/** The days of a timed entry. An end at local midnight does not touch that day, unless the entry has no length. */
function timedSpan(occurrence: ICalendarOccurrence, seconds: number): IDaySpan {
    const firstDay = occurrence.startLocal.slice(0, 10);
    const endDay = occurrence.endLocal.slice(0, 10);
    if (seconds <= 0) return { firstDay, lastDay: firstDay };
    return { firstDay, lastDay: minutesOfDay(occurrence.endLocal) === 0 ? addDays(endDay, -1) : endDay };
}

/** True when the day lies inside the span. */
function inSpan(day: Day, span: IDaySpan): boolean {
    return daysBetween(span.firstDay, day) >= 0 && daysBetween(day, span.lastDay) >= 0;
}

/** The segment of a timed entry on one day of its span. A wall end before the wall start gives no height. */
function segmentOf(occurrence: ICalendarOccurrence, day: Day, span: IDaySpan, seconds: number): ICalendarSegment {
    const continuesBefore = day !== span.firstDay;
    const continuesAfter = day !== span.lastDay;
    const startMinute = continuesBefore ? 0 : minutesOfDay(occurrence.startLocal);
    let endMinute: number;
    if (seconds <= 0) {
        // zero length, or a wall end before the wall start in the double hour of a time change
        endMinute = startMinute;
    } else if (continuesAfter || minutesOfDay(occurrence.endLocal) === 0) {
        // the entry goes on, or ends right at the next midnight
        endMinute = DAY_MINUTES;
    } else {
        endMinute = minutesOfDay(occurrence.endLocal);
    }
    return { occurrence, day, startMinute, endMinute, continuesBefore, continuesAfter };
}

/**
 * Splits the occurrences into bars and segments of the shown days. The days can leave out hidden
 * days, only shown days get segments, and a bar must touch at least one shown day.
 */
export function splitOccurrences(occurrences: ReadonlyArray<ICalendarOccurrence>, days: ReadonlyArray<Day>): ICalendarSplit {
    const segments: Record<Day, ICalendarSegment[]> = Object.fromEntries(days.map((day) => [day, [] as ICalendarSegment[]]));
    const bars: ICalendarOccurrence[] = [];
    for (const occurrence of occurrences) {
        if (occurrence.allDay) {
            const span = allDaySpan(occurrence);
            if (days.some((day) => inSpan(day, span))) bars.push(occurrence);
            continue;
        }
        const seconds = localSecondsBetween(occurrence.startLocal, occurrence.endLocal);
        const span = timedSpan(occurrence, seconds);
        // a timed background entry is never a bar, so its times stay visible as bands
        if (seconds >= DAY_SECONDS && !occurrence.background) {
            if (days.some((day) => inSpan(day, span))) bars.push(occurrence);
            continue;
        }
        for (const day of days) {
            if (inSpan(day, span)) segments[day].push(segmentOf(occurrence, day, span, seconds));
        }
    }
    return { bars, segments };
}
