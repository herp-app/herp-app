import type { IValues } from "herp-types";
import { addDays, type Day } from "herp-times";
import { getHid } from "../../../utils/helper";

/**
 * @file The layout of planner days. Records go on their shown day or into the backlog. Records on a
 * hidden day of the window are only counted, on the shown day next to them. Inside a day
 * the cards with the same group value form a group. Groups are ordered by the smallest rank of their
 * cards, cards by rank, and a card without a group value stands alone at its rank. A card without a
 * rank comes first, like the database sorts a missing value. The sums of a capacity add a number
 * field per day, and the limits of a day come from a fixed value or from limit records (several
 * records on one day are summed). No React and no zone here.
 */

/** A card that stands alone in a day. */
export interface IPlannerCardEntry<R extends IValues> {
    kind: "card";
    record: R;
    rank: number | undefined;
}

/** The cards of a day with the same group value. */
export interface IPlannerGroupEntry<R extends IValues> {
    kind: "group";
    /** The group value as text, the hid for a reference. */
    key: string;
    /** The stored value of the first card, for the display widget of the group field. */
    value: unknown;
    /** The cards in rank order. */
    cards: Array<R>;
    /** The smallest rank of the cards, the place of the group in the day. */
    minRank: number | undefined;
}

export type IPlannerEntry<R extends IValues> = IPlannerCardEntry<R> | IPlannerGroupEntry<R>;

/** The records of the window split into the shown days and the backlog. */
export interface IPlannerSplit<R extends IValues> {
    /** Every shown day, also an empty one, with its records in load order. */
    byDay: Record<Day, Array<R>>;
    /** The records with an empty date, in load order. */
    backlog: Array<R>;
}

/** The load of one capacity on one day. */
export interface ICapacityLoad {
    sum: number;
    /** Without a limit the day shows only the sum. */
    limit?: number;
    /** sum / limit, only for a limit above 0. */
    ratio?: number;
    /** The sum lies above the limit. The bar turns red, a drop is still allowed. */
    over: boolean;
}

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

const isEmptyDate = (value: unknown): boolean => value === undefined || value === null || value === "";

/** The rank of a record, or undefined when it has no finite number. */
export function rankOf(record: IValues, rankKey: string): number | undefined {
    const rank = record[rankKey];
    return isNumber(rank) ? rank : undefined;
}

/**
 * Puts records on their shown day or into the backlog. A record on a day that is not shown (a
 * margin day of a chunk, a hidden weekend) is left out. A record whose date is set but can not be
 * read is left out as well, it belongs to no day and the backlog query does not find it either.
 */
export function splitByDay<R extends IValues>(
    records: ReadonlyArray<R>,
    dateKey: string,
    dayOf: (value: unknown) => Day | undefined,
    days: ReadonlyArray<Day>,
): IPlannerSplit<R> {
    const byDay: Record<Day, Array<R>> = Object.fromEntries(days.map((day) => [day, [] as Array<R>]));
    const backlog: Array<R> = [];
    for (const record of records) {
        const value = record[dateKey];
        if (isEmptyDate(value)) {
            backlog.push(record);
            continue;
        }
        const day = dayOf(value);
        if (day !== undefined && Object.prototype.hasOwnProperty.call(byDay, day)) byDay[day].push(record);
    }
    return { byDay, backlog };
}

/** The days of the window and the days of it that are shown. */
export interface IPlannerWindowSpan {
    firstDay: Day;
    /** The day after the last day of the window. */
    endDay: Day;
    /** The shown days in order. */
    days: ReadonlyArray<Day>;
}

/**
 * The shown day each hidden day of the window counts on: the last shown day before it, or the first
 * shown day after it when the hidden day lies at the start of the window.
 */
function hiddenDayAnchorsOf(span: IPlannerWindowSpan): Map<Day, Day> {
    const shown = new Set(span.days);
    const anchors = new Map<Day, Day>();
    let before: Day | undefined;
    const waiting: Array<Day> = [];
    // the days are "YYYY-MM-DD", so the text order is the day order
    for (let day = span.firstDay; day < span.endDay; day = addDays(day, 1)) {
        if (!shown.has(day)) {
            if (before === undefined) waiting.push(day);
            else anchors.set(day, before);
            continue;
        }
        before = day;
        for (const hidden of waiting) anchors.set(hidden, day);
        waiting.length = 0;
    }
    return anchors;
}

/**
 * Counts the records on hidden days of the window (a hidden weekend). They show on no day, so the
 * count goes on the shown day next to them (see hiddenDayAnchorsOf). A record outside the window,
 * in the backlog or with a date that can not be read counts nothing. The sums do not change.
 */
export function hiddenDayCountsOf(
    records: ReadonlyArray<IValues>,
    dateKey: string,
    dayOf: (value: unknown) => Day | undefined,
    span: IPlannerWindowSpan,
): Record<Day, number> {
    const anchors = hiddenDayAnchorsOf(span);
    const counts: Record<Day, number> = {};
    for (const record of records) {
        // an empty date gives no day, so the backlog counts nothing here
        const day = dayOf(record[dateKey]);
        const anchor = day === undefined ? undefined : anchors.get(day);
        if (anchor !== undefined) counts[anchor] = (counts[anchor] ?? 0) + 1;
    }
    return counts;
}

/**
 * The group of a value as text. A reference gives its hid, also when it is loaded. An empty value,
 * a list or an object without a hid gives no group.
 */
export function groupValueOf(value: unknown): string | undefined {
    if (typeof value === "string") return value === "" ? undefined : value;
    if (typeof value === "number") return Number.isFinite(value) ? String(value) : undefined;
    if (value && typeof value === "object") return getHid(value) || undefined;
    return undefined;
}

/** Ascending by rank, a missing rank first. Array.sort is stable, so equal ranks keep the load order. */
function byRank<R extends IValues>(records: ReadonlyArray<R>, rankKey: string): Array<R> {
    // two missing ranks give NaN, the "|| 0" makes them equal
    return [...records].sort((left, right) =>
        (rankOf(left, rankKey) ?? Number.NEGATIVE_INFINITY) - (rankOf(right, rankKey) ?? Number.NEGATIVE_INFINITY)
        || 0);
}

/**
 * The entries of one day: groups and single cards. The cards are sorted by rank first, so a group
 * takes its place at its first card, which is its smallest rank.
 */
export function layoutDay<R extends IValues>(records: ReadonlyArray<R>, keys: { rankKey: string; groupKey?: string }): Array<IPlannerEntry<R>> {
    const entries: Array<IPlannerEntry<R>> = [];
    const groups = new Map<string, IPlannerGroupEntry<R>>();
    for (const record of byRank(records, keys.rankKey)) {
        const rank = rankOf(record, keys.rankKey);
        const value = keys.groupKey ? record[keys.groupKey] : undefined;
        const key = keys.groupKey ? groupValueOf(value) : undefined;
        if (key === undefined) {
            entries.push({ kind: "card", record, rank });
            continue;
        }
        const group = groups.get(key);
        if (group) {
            group.cards.push(record);
            continue;
        }
        const created: IPlannerGroupEntry<R> = { kind: "group", key, value, cards: [record], minRank: rank };
        groups.set(key, created);
        entries.push(created);
    }
    return entries;
}

/** The sum of a number field over records. A value that is no finite number counts nothing. */
export function sumOf(records: ReadonlyArray<IValues>, key: string): number {
    let sum = 0;
    for (const record of records) {
        const value = record[key];
        if (isNumber(value)) sum += value;
    }
    return sum;
}

/** The sum of a number field for every day. */
export function daySums(byDay: Readonly<Record<Day, ReadonlyArray<IValues>>>, sumKey: string): Record<Day, number> {
    return Object.fromEntries(Object.entries(byDay).map(([day, records]) => [day, sumOf(records, sumKey)]));
}

/** The same limit on every shown day. */
export function fixedLimits(value: number, days: ReadonlyArray<Day>): Record<Day, number> {
    return Object.fromEntries(days.map((day) => [day, value]));
}

/**
 * The limits of the shown days from the records of a limit entity. Several records on one day are
 * summed. A day without a record with a number gets no limit, it shows only its sum.
 */
export function limitsFromRecords(
    records: ReadonlyArray<IValues>,
    dateKey: string,
    dayOf: (value: unknown) => Day | undefined,
    valueKey: string,
    days: ReadonlyArray<Day>,
): Record<Day, number> {
    const shown = new Set(days);
    const limits: Record<Day, number> = {};
    for (const record of records) {
        const value = record[valueKey];
        if (!isNumber(value)) continue;
        const day = dayOf(record[dateKey]);
        if (day === undefined || !shown.has(day)) continue;
        limits[day] = (limits[day] ?? 0) + value;
    }
    return limits;
}

/** The load of a capacity on a day. Over is a sum above the limit. */
export function capacityLoadOf(sum: number, limit: number | undefined): ICapacityLoad {
    if (limit === undefined) return { sum, over: false };
    const load: ICapacityLoad = { sum, limit, over: sum > limit };
    if (limit > 0) load.ratio = sum / limit;
    return load;
}
