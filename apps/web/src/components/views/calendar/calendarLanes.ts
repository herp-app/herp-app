import { addDays, type Day } from "herp-times";
import type { ICalendarBar, ICalendarOccurrence, ICalendarPlacedBar } from "./calendarTypes";

/**
 * @file The bars of the all-day band (week, work week, day) and of a month row (plan 5.4). A bar
 * is an all-day entry or a timed entry of 24 hours and more; the caller decides which entries are
 * bars. A bar covers the shown days between its first local day and its end day (exclusive). The
 * shown days may skip hidden weekends. Bars are packed into lanes: the longest first, then the
 * earlier start, then the id, and each bar takes the lowest lane that is free on all its days.
 * placeBars places every occurrence it gets. The caller removes background occurrences first: they
 * are drawn as a band behind the day columns and take no lane.
 * The days come from startLocal and endLocal, which are already in the display zone, so no zone
 * is needed here. No React here.
 */

/** The day "YYYY-MM-DD" at the start of a local time or a day. */
function dayOf(local: string): Day {
    return local.slice(0, 10);
}

/** The first and the exclusive end day of an occurrence. */
function dayRangeOf(occurrence: ICalendarOccurrence): { startDay: Day; endDay: Day } {
    const startDay = dayOf(occurrence.startLocal);
    if (occurrence.allDay) return { startDay, endDay: dayOf(occurrence.endLocal) };
    // a timed end at local midnight does not touch its day, any later time does
    const endLocalDay = dayOf(occurrence.endLocal);
    const endsAtMidnight = /T00:00(:00)?$/.test(occurrence.endLocal);
    const endDay = endsAtMidnight ? endLocalDay : addDays(endLocalDay, 1);
    // an entry has at least its start day
    return { startDay, endDay: endDay > startDay ? endDay : addDays(startDay, 1) };
}

/**
 * The bar of an occurrence over the shown days, or undefined when it covers none of them.
 * continuesBefore and continuesAfter say that its real start or end is not drawn: it lies before
 * its first or after its last covered day, also on a hidden weekend day in between.
 */
function barOf(occurrence: ICalendarOccurrence, days: Array<Day>): ICalendarBar | undefined {
    const { startDay, endDay } = dayRangeOf(occurrence);
    // the days are "YYYY-MM-DD", so the text order is the day order
    let firstIndex = -1;
    let lastIndex = -1;
    days.forEach((day, index) => {
        if (day >= startDay && day < endDay) {
            if (firstIndex < 0) firstIndex = index;
            lastIndex = index;
        }
    });
    if (firstIndex < 0) return undefined;
    return {
        occurrence,
        firstIndex,
        lastIndex,
        continuesBefore: startDay < days[firstIndex],
        continuesAfter: endDay > addDays(days[lastIndex], 1),
    };
}

/** Longest first (in shown days), then the earlier start moment, then the id. */
function compareBars(left: ICalendarBar, right: ICalendarBar): number {
    const leftLength = left.lastIndex - left.firstIndex;
    const rightLength = right.lastIndex - right.firstIndex;
    if (leftLength !== rightLength) return rightLength - leftLength;
    const startDelta = left.occurrence.start.getTime() - right.occurrence.start.getTime();
    if (startDelta !== 0) return startDelta;
    const leftId = left.occurrence.id;
    const rightId = right.occurrence.id;
    return leftId < rightId ? -1 : leftId > rightId ? 1 : 0;
}

/**
 * The bars of the occurrences over the shown days, with their lanes, in the packing order.
 * Occurrences that cover none of the shown days are left out. `days` are the shown days in order.
 */
export function placeBars(occurrences: Array<ICalendarOccurrence>, days: Array<Day>): Array<ICalendarPlacedBar> {
    const bars = occurrences
        .map((occurrence) => barOf(occurrence, days))
        .filter((bar): bar is ICalendarBar => bar !== undefined)
        .sort(compareBars);
    // used[lane][dayIndex] is true when a bar lies there
    const used: Array<Array<boolean>> = [];
    return bars.map((bar) => {
        let lane = 0;
        while (used[lane]?.slice(bar.firstIndex, bar.lastIndex + 1).some(Boolean)) lane++;
        used[lane] ??= [];
        for (let index = bar.firstIndex; index <= bar.lastIndex; index++) used[lane][index] = true;
        return { ...bar, lane };
    });
}

/**
 * The lanes each shown day needs: its highest used lane plus one, 0 without bars. A day can need
 * more lanes than it has bars, when a lower lane is free there. Days at or after dayCount are ignored.
 */
export function lanesOfDays(bars: Array<ICalendarPlacedBar>, dayCount: number): Array<number> {
    const lanes = new Array<number>(Math.max(0, dayCount)).fill(0);
    for (const bar of bars) {
        const last = Math.min(bar.lastIndex, dayCount - 1);
        for (let index = Math.max(0, bar.firstIndex); index <= last; index++) {
            lanes[index] = Math.max(lanes[index], bar.lane + 1);
        }
    }
    return lanes;
}
