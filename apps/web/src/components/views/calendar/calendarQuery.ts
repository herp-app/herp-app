import type { IFilter, IFilterFields } from "herp-types";
import { dayBounds, type Day } from "herp-times";
import { andBranch } from "../viewQueryHelpers";
import type { IWindowRange } from "../window/windowChunks";
import type { CalendarDateFieldType, ICalendarFieldsTime, ICalendarTime } from "./calendarTypes";

/**
 * @file The query of a calendar view. The window is the shown days in the display zone.
 * Every load range of a chunk becomes one condition under `$and`, so it never widens an `$or` of the
 * view. A dateRange field filters by its start and its series end (at or after the range start, so an
 * entry without length on a chunk border is not lost). Single fields filter by start and end. An
 * entry with a date start and an empty optional end, or without an end field, is `defaultDuration`
 * long, so the filter looks back that far. A dateOnly start is always one whole day, so it never
 * looks back. A dateOnly field holds a day as text, so it always gets plain day texts and never an
 * ISO text. A date field gets ISO texts. The chunks already add one day at month borders, so the UTC
 * day of a range is enough when start and end have the same type. When they have different types,
 * the end looks back one day more: a cut inside a month has no extra day, and in far-west or far-east
 * zones the day of a dateOnly value and the moment of a date value can lie on different sides of the
 * cut. The display zone is a parameter, the zone of the browser or the process never counts. No
 * React here.
 */

export interface ICalendarQueryWindow {
    /** The moments of the shown days in the display zone. The end is not part of it. */
    window: IWindowRange;
    /** The condition of one load range of a chunk, as its own `$and` branch. */
    rangeFilter: (range: IWindowRange) => IFilter;
}

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** The UTC day of a moment, the day it lies in. */
function utcDayOf(moment: Date): Day {
    return moment.toISOString().slice(0, 10);
}

/** The first UTC day that starts at or after a moment, for an end that is not part of a range. */
function utcDayAtOrAfter(moment: Date): Day {
    const floor = Math.floor(moment.getTime() / DAY_MS) * DAY_MS;
    return utcDayOf(new Date(floor === moment.getTime() ? floor : floor + DAY_MS));
}

/** The default duration in minutes. A broken or negative value counts as 0, so the filter never looks forward. */
function durationOf(time: ICalendarFieldsTime): number {
    return Number.isFinite(time.defaultDuration) && time.defaultDuration > 0 ? time.defaultDuration : 0;
}

/** The bound "before the range end" for a field of this type. */
function upperOf(type: CalendarDateFieldType, range: IWindowRange): string {
    return type === "dateOnly" ? utcDayAtOrAfter(range.end) : range.end.toISOString();
}

/** The bound "at or after the range start" for a field of this type, `extraDays` earlier. */
function lowerOf(type: CalendarDateFieldType, range: IWindowRange, extraDays = 0): string {
    const start = new Date(range.start.getTime() - extraDays * DAY_MS);
    return type === "dateOnly" ? utcDayOf(start) : start.toISOString();
}

/**
 * The lowest start of an entry that has no end. A date start is `defaultDuration` long, so it looks
 * back the minutes. A dateOnly start is always one whole day, so it does not look back.
 */
function startLowerOf(time: ICalendarFieldsTime, range: IWindowRange): string {
    if (time.startType === "dateOnly") return utcDayOf(range.start);
    return new Date(range.start.getTime() - durationOf(time) * MINUTE_MS).toISOString();
}

/** The condition of single fields for one load range. */
function fieldsConditionOf(time: ICalendarFieldsTime, range: IWindowRange): IFilterFields {
    const { startKey, startType, endKey, endType } = time;
    const startBefore = upperOf(startType, range);
    if (!endKey) {
        return { [startKey]: { $gte: startLowerOf(time, range), $lt: startBefore } };
    }
    const endFieldType = endType ?? startType;
    // a start and an end of different types look one day further back, see the file comment
    const endAfter = { [endKey]: { $gte: lowerOf(endFieldType, range, endFieldType === startType ? 0 : 1) } };
    if (!time.endOptional) {
        return { [startKey]: { $lt: startBefore }, ...endAfter };
    }
    return {
        [startKey]: { $lt: startBefore },
        $or: [
            endAfter,
            { [endKey]: { $exists: false }, [startKey]: { $gte: startLowerOf(time, range) } },
        ],
    };
}

/** The condition of a dateRange field for one load range. */
function rangeConditionOf(key: string, range: IWindowRange): IFilterFields {
    // The server derives seriesEnd on every write, so it is always there. A missing seriesEnd would need
    // its own $or branch only once records can recur.
    return {
        [`${key}.start`]: { $lt: range.end.toISOString() },
        // at or after, so an entry without length on the border of two chunks is not lost
        [`${key}.seriesEnd`]: { $gte: range.start.toISOString() },
    };
}

/** The window of the shown days and the filter of a load range, for the time block of a calendar. */
export function calendarWindowOf(time: ICalendarTime, firstDay: Day, endDay: Day, displayZone: string): ICalendarQueryWindow {
    return {
        window: { start: dayBounds(firstDay, displayZone).start, end: dayBounds(endDay, displayZone).start },
        rangeFilter: (range) => {
            const condition = time.kind === "range" ? rangeConditionOf(time.key, range) : fieldsConditionOf(time, range);
            // the condition is never empty, so andBranch always gives a filter
            return andBranch(condition) as IFilter;
        },
    };
}
