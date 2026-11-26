import type { IFilter, IListSort } from "herp-types";
import { addDays, dayBounds, toLocal, type Day } from "herp-times";
import { andBranch } from "../viewQueryHelpers";
import type { IWindowRange } from "../window/windowChunks";
import type { PlannerDateFieldType } from "./plannerKeys";

/**
 * @file The queries of a planner. A day of the planner is a business day, every user must see a
 * card on the same day. A dateOnly field holds the day as text, so its window is a string range
 * without a zone. A date field holds a moment, so its window uses the day bounds of the tenant zone
 * and the day of a record is its local day in that zone. The backlog asks only for a missing date
 * (`$exists: false`), because a cleared date is missing in the database and the api refuses
 * `$eq: null` on a date field. No React here.
 */

/** How the planner loads and reads one date field (of the main entity or of a limit entity). */
export interface IPlannerDateWindow {
    /** The key of the date field in the records. */
    key: string;
    fieldType: PlannerDateFieldType;
    /** The moments the window covers, for useWindowQuery. The end is not part of it. */
    window: IWindowRange;
    /** The filter of one load range of a chunk. */
    rangeFilter: (range: IWindowRange) => IFilter;
    /** The planner day of a stored value. Undefined when it is empty or can not be read. */
    dayOf: (value: unknown) => Day | undefined;
    /** The moments of a day. UTC midnight to UTC midnight for dateOnly, the tenant zone for date. */
    boundsOf: (day: Day) => IWindowRange;
}

export interface IPlannerDateWindowInput {
    key: string;
    fieldType: PlannerDateFieldType;
    firstDay: Day;
    /** The day after the last day of the window. */
    endDay: Day;
    /** The tenant zone. Only a date field uses it. */
    zone: string;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A stored dateOnly value, "YYYY-MM-DD" maybe followed by a time. */
const DATE_ONLY_VALUE = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

/** UTC midnight of a day. */
function utcMidnightOf(day: Day): Date {
    return new Date(`${day}T00:00:00.000Z`);
}

/** The UTC day of a moment, the day it lies in. */
function utcDayOf(moment: Date): Day {
    return moment.toISOString().slice(0, 10);
}

/** The first UTC day that starts at or after a moment, for an end that is not part of a range. */
function utcDayAtOrAfter(moment: Date): Day {
    const floor = Math.floor(moment.getTime() / DAY_MS) * DAY_MS;
    return utcDayOf(new Date(floor === moment.getTime() ? floor : floor + DAY_MS));
}

function dateOnlyDayOf(value: unknown): Day | undefined {
    if (typeof value !== "string") return undefined;
    const day = DATE_ONLY_VALUE.exec(value)?.[1];
    if (!day) return undefined;
    try {
        // addDays checks that the day exists
        return addDays(day, 0);
    } catch {
        return undefined;
    }
}

function dateDayOf(value: unknown, zone: string): Day | undefined {
    if (typeof value !== "string" && !(value instanceof Date)) return undefined;
    try {
        return toLocal(value, zone).slice(0, 10);
    } catch {
        return undefined;
    }
}

/** The window, the range filter and the day of a record for one date field. */
export function plannerDateWindowOf(input: IPlannerDateWindowInput): IPlannerDateWindow {
    const { key, fieldType, firstDay, endDay, zone } = input;
    if (fieldType === "dateOnly") {
        const boundsOf = (day: Day): IWindowRange => ({ start: utcMidnightOf(day), end: utcMidnightOf(addDays(day, 1)) });
        return {
            key,
            fieldType,
            window: { start: utcMidnightOf(firstDay), end: utcMidnightOf(endDay) },
            // always plain days, an ISO text would fall to the day of the server process
            rangeFilter: (range) => ({ _hid: "", fields: { [key]: { $gte: utcDayOf(range.start), $lt: utcDayAtOrAfter(range.end) } } }),
            dayOf: dateOnlyDayOf,
            boundsOf,
        };
    }
    const boundsOf = (day: Day): IWindowRange => dayBounds(day, zone);
    return {
        key,
        fieldType,
        window: { start: dayBounds(firstDay, zone).start, end: dayBounds(endDay, zone).start },
        rangeFilter: (range) => ({ _hid: "", fields: { [key]: { $gte: range.start.toISOString(), $lt: range.end.toISOString() } } }),
        dayOf: (value) => dateDayOf(value, zone),
        boundsOf,
    };
}

/**
 * The shown days an overflow chunk touches. The chunks are UTC days, so for a date field one chunk
 * can mark two local days. The result keeps the order of `days`.
 */
export function overflowDaysOf(overflow: ReadonlyArray<IWindowRange>, days: ReadonlyArray<Day>, dateWindow: Pick<IPlannerDateWindow, "boundsOf">): Array<Day> {
    return days.filter((day) => {
        const bounds = dateWindow.boundsOf(day);
        return overflow.some((chunk) => bounds.start.getTime() < chunk.end.getTime() && bounds.end.getTime() > chunk.start.getTime());
    });
}

/** The backlog condition: the date is missing. Its own `$and` branch, so it never widens an `$or` of the view. */
export function backlogFilterOf(dateKey: string): IFilter {
    return andBranch({ [dateKey]: { $exists: false } }) as IFilter;
}

/** The sort of the window, the rank rising. The planner ignores the sort of the view. */
export function rankSortOf(rankKey: string): IListSort {
    return { [rankKey]: 1 };
}

function isListSort(value: unknown): value is IListSort {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const entries = Object.entries(value);
    return entries.length > 0 && entries.every(([, direction]) => direction === 1 || direction === -1);
}

/**
 * The sort of the backlog: its own sort (backlog.sort, a JSON IListSort) or the rank. `byRank` says
 * whether the backlog shows the cards in rank order, only then a drop ranks between its neighbours.
 * A text that is no sort falls back to the rank.
 */
export function backlogSortOf(sortText: string | undefined, rankKey: string): { sort: IListSort; byRank: boolean } {
    let sort: IListSort | undefined;
    if (sortText) {
        try {
            const parsed: unknown = JSON.parse(sortText);
            if (isListSort(parsed)) sort = parsed;
        } catch {
            sort = undefined;
        }
    }
    if (!sort) return { sort: rankSortOf(rankKey), byRank: true };
    const keys = Object.keys(sort);
    return { sort, byRank: keys.length === 1 && keys[0] === rankKey && sort[rankKey] === 1 };
}
