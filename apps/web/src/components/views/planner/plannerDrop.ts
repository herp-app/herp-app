import { RANK_STEP, rankBetween } from "herp-types/utils";
import type { IValues } from "herp-types";
import { dayBounds, toInstant, toLocal, type Day } from "herp-times";
import { getHid } from "../../../utils/helper";
import { sameFieldValue } from "./pendingWrites";
import type { IPlannerKeys, PlannerDateFieldType } from "./plannerKeys";
import { groupValueOf, layoutDay, rankOf, type IPlannerEntry } from "./plannerLayout";

/**
 * @file The writes of a planner drop. It knows no React, no dnd-kit and no axios. A card on a day
 * gets the day, a pin and a rank between its neighbours. A card in the backlog gets an empty date
 * and no pin. The neighbours are the cards of the group of the card inside the day, or the entries
 * of the day for a card without a group. When the ranks do not fit (a neighbour without a rank,
 * equal neighbours, no room left) the whole target list is numbered again in the shown order.
 * rankBetween is never called with neighbours in the wrong order. A field that keeps its value is
 * left out of a write, and a write without fields is dropped.
 */

/** A place in a list of ranks: the hid and its rank (missing when the record has none). */
export interface IRankedCard {
    hid: string;
    rank?: number | null;
}

/** One write of a drop: the record and the fields it gets. null empties a field. */
export interface IPlannedWrite {
    hid: string;
    patch: Record<string, unknown>;
}

/**
 * Where a drop lands. Every index counts in the layout of the target without the dragged cards.
 * - day: between the entries of the day (groups and single cards).
 * - group: between the cards of the group of the dragged cards in that day.
 * - backlog: between the backlog cards in rank order. Ignored when the backlog has its own sort.
 */
export type PlannerDropPlace =
    | { kind: "day"; day: Day; index: number }
    | { kind: "group"; day: Day; index: number }
    | { kind: "backlog"; index: number };

export interface IPlanDropInput<R extends IValues> {
    keys: IPlannerKeys;
    fieldType: PlannerDateFieldType;
    /** The tenant zone. A date field keeps its local time in it. */
    zone: string;
    /** The dragged records in shown order: one card, or all cards of a group. They share one group value. */
    dragged: ReadonlyArray<R>;
    /** The records of the target day or the loaded backlog, in any order. The dragged ones may be among them. */
    target: ReadonlyArray<R>;
    place: PlannerDropPlace;
    /** False when the backlog has its own sort (backlog.sort). A backlog drop then keeps the rank. Default true. */
    backlogByRank?: boolean;
    step?: number;
}

const usable = (rank: number | null | undefined): rank is number => typeof rank === "number" && Number.isFinite(rank);

const clamp = (index: number, length: number): number => Math.max(0, Math.min(Math.trunc(index) || 0, length));

/** The neighbours at a place. Undefined bounds are no neighbour. `ok` is false when a neighbour has no rank or the pair is not rising. */
function boundsAt(cards: ReadonlyArray<IRankedCard>, at: number): { ok: boolean; lower?: number; upper?: number } {
    const before = at > 0 ? cards[at - 1].rank : undefined;
    const after = at < cards.length ? cards[at].rank : undefined;
    if (at > 0 && !usable(before)) return { ok: false };
    if (at < cards.length && !usable(after)) return { ok: false };
    const lower = usable(before) ? before : undefined;
    const upper = usable(after) ? after : undefined;
    // an equal or inverted pair is a list out of order (two writers at once), number again
    if (lower !== undefined && upper !== undefined && lower >= upper) return { ok: false };
    return { ok: true, lower, upper };
}

/** True when the ranks rise and lie strictly between the bounds. */
function risingInside(ranks: ReadonlyArray<number>, lower: number | undefined, upper: number | undefined): boolean {
    for (let i = 0; i < ranks.length; i++) {
        const below = i === 0 ? lower : ranks[i - 1];
        if (below !== undefined && !(ranks[i] > below)) return false;
    }
    return upper === undefined || ranks.length === 0 || ranks[ranks.length - 1] < upper;
}

/**
 * The ranks for `count` cards placed at `index` of `cards` (the list without the dragged cards).
 * Undefined when they do not fit: a neighbour without a rank, neighbours in the wrong order or no
 * room left between them. Then the caller numbers the whole list again. It never throws.
 */
export function ranksAt(cards: ReadonlyArray<IRankedCard>, index: number, count: number = 1, step: number = RANK_STEP): Array<number> | undefined {
    if (count <= 0) return [];
    const { ok, lower, upper } = boundsAt(cards, clamp(index, cards.length));
    if (!ok) return undefined;
    const ranks: Array<number> = [];
    if (lower !== undefined && upper !== undefined && count > 1) {
        // cut the gap into count + 1 equal parts, so no end of it gets crowded
        const part = (upper - lower) / (count + 1);
        for (let i = 1; i <= count; i++) ranks.push(lower + part * i);
    } else if (upper !== undefined && lower === undefined) {
        // only a card after: step down from it, the last dragged card first
        let next: number | undefined = upper;
        for (let i = 0; i < count; i++) {
            next = rankBetween(undefined, next, step);
            if (next === undefined) return undefined;
            ranks.unshift(next);
        }
    } else if (upper !== undefined) {
        // one card between two neighbours, the midpoint
        const rank = rankBetween(lower, upper, step);
        if (rank === undefined) return undefined;
        ranks.push(rank);
    } else {
        // only a card before, or an empty list: step up
        let previous: number | undefined = lower;
        for (let i = 0; i < count; i++) {
            previous = rankBetween(previous, undefined, step);
            if (previous === undefined) return undefined;
            ranks.push(previous);
        }
    }
    // the float precision can run out, then the ranks do not rise inside the gap
    return risingInside(ranks, lower, upper) ? ranks : undefined;
}

/** Numbers a list again, `step, 2 * step, …` in the given order. Only the changed ranks come back. */
export function renumber(cards: ReadonlyArray<IRankedCard>, step: number = RANK_STEP): Array<{ hid: string; rank: number }> {
    const changed: Array<{ hid: string; rank: number }> = [];
    cards.forEach((card, position) => {
        const rank = step * (position + 1);
        if (card.rank !== rank) changed.push({ hid: card.hid, rank });
    });
    return changed;
}

/**
 * The new value of the date field for a card moved to `day`. A dateOnly field takes the day as
 * text. A date field keeps its local time in the tenant zone (with seconds and milliseconds) and
 * changes only the day. A date that is already on the day stays as it is. A card without a date
 * (from the backlog) or with a date that can not be read gets the first moment of the day in the
 * tenant zone.
 */
export function dateOnDay(current: unknown, day: Day, fieldType: PlannerDateFieldType, zone: string): string {
    if (fieldType === "dateOnly") return day;
    const dayStart = (): string => dayBounds(day, zone).start.toISOString();
    if (typeof current !== "string" && typeof current !== "number" && !(current instanceof Date)) return dayStart();
    if (current === "") return dayStart();
    try {
        const local = toLocal(current, zone);
        // a date already on the day stays the same moment. A new instant would take the first run of a repeated hour
        if (local.slice(0, 10) === day) return new Date(current).toISOString();
        const epoch = new Date(current).getTime();
        const millis = ((epoch % 1000) + 1000) % 1000;
        return new Date(toInstant(`${day}${local.slice(10)}`, zone).getTime() + millis).toISOString();
    } catch {
        return dayStart();
    }
}

/** The place of an entry in the neighbour line of a day: a card by its rank, a group by its smallest rank. */
function entryCardOf<R extends IValues>(entry: IPlannerEntry<R>): IRankedCard {
    return entry.kind === "card"
        ? { hid: getHid(entry.record._hid), rank: entry.rank }
        : { hid: `group:${entry.key}`, rank: entry.minRank };
}

/** The neighbour line of a drop, the index in it, and the place of the dragged cards in the shown order of all cards. */
interface IDropLine<R extends IValues> {
    line: Array<IRankedCard>;
    index: number;
    /** All target cards in shown order, without the dragged ones. A new numbering follows it. */
    flat: Array<R>;
    flatAt: number;
}

function backlogLineOf<R extends IValues>(rest: ReadonlyArray<R>, rankKey: string, index: number): IDropLine<R> {
    const flat = layoutDay(rest, { rankKey }).map((entry) => (entry as { record: R }).record);
    const line = flat.map((record) => ({ hid: getHid(record._hid), rank: rankOf(record, rankKey) }));
    const at = clamp(index, line.length);
    return { line, index: at, flat, flatAt: at };
}

function dayLineOf<R extends IValues>(rest: ReadonlyArray<R>, keys: IPlannerKeys, groupKey: string | undefined, place: PlannerDropPlace): IDropLine<R> {
    const entries = layoutDay(rest, { rankKey: keys.rankKey, groupKey: keys.groupKey });
    const flat = entries.flatMap((entry) => (entry.kind === "card" ? [entry.record] : entry.cards));
    const flatStartOf = (entryIndex: number): number => entries
        .slice(0, entryIndex)
        .reduce((count, entry) => count + (entry.kind === "card" ? 1 : entry.cards.length), 0);
    const groupIndex = groupKey === undefined
        ? -1
        : entries.findIndex((entry) => entry.kind === "group" && entry.key === groupKey);
    if (groupIndex >= 0) {
        // the day has the group of the card: the card joins it, its neighbours are the group cards
        const group = entries[groupIndex] as { cards: Array<R> };
        const cardIndex = place.kind === "group"
            ? clamp(place.index, group.cards.length)
            : (clamp(place.index, entries.length) <= groupIndex ? 0 : group.cards.length);
        // at the start of the group the entry before it is the lower bound, so the group keeps its place
        const before = groupIndex > 0 ? [entryCardOf(entries[groupIndex - 1])] : [];
        return {
            line: [...before, ...group.cards.map((record) => ({ hid: getHid(record._hid), rank: rankOf(record, keys.rankKey) }))],
            index: cardIndex + before.length,
            flat,
            flatAt: flatStartOf(groupIndex) + cardIndex,
        };
    }
    // a new entry of the day: a group the day does not have yet goes to the end on a group place
    const entryIndex = place.kind === "group" ? entries.length : clamp(place.index, entries.length);
    return { line: entries.map(entryCardOf), index: entryIndex, flat, flatAt: flatStartOf(entryIndex) };
}

/** True when the current ranks of the dragged cards already fit the place, then they stay. */
function ranksFit(line: ReadonlyArray<IRankedCard>, index: number, ranks: ReadonlyArray<number | undefined>): ranks is Array<number> {
    if (!ranks.every(usable)) return false;
    const { ok, lower, upper } = boundsAt(line, index);
    return ok && risingInside(ranks as Array<number>, lower, upper);
}

/**
 * The writes of a drop. The dragged cards come first in their order, then the rank-only writes of
 * the other cards when the target is numbered again.
 */
export function planDrop<R extends IValues>(input: IPlanDropInput<R>): Array<IPlannedWrite> {
    const { keys, fieldType, zone, dragged, place, backlogByRank = true, step = RANK_STEP } = input;
    if (dragged.length === 0) return [];
    const draggedHids = new Set(dragged.map((record) => getHid(record._hid)));
    const rest = input.target.filter((record) => !draggedHids.has(getHid(record._hid)));

    const fieldsOf = (record: R): Record<string, unknown> => {
        const patch: Record<string, unknown> = {};
        if (place.kind === "backlog") {
            // null empties the field on an update, a missing key would keep it
            patch[keys.dateKey] = null;
            if (keys.pinKey) patch[keys.pinKey] = false;
        } else {
            patch[keys.dateKey] = dateOnDay(record[keys.dateKey], place.day, fieldType, zone);
            if (keys.pinKey) patch[keys.pinKey] = true;
        }
        return patch;
    };
    const changedOnly = (record: R, patch: Record<string, unknown>): IPlannedWrite => {
        const changed: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
            const current = record[key];
            // a missing pin counts as false
            const same = key === keys.pinKey ? Boolean(current) === value : sameFieldValue(current, value);
            if (!same) changed[key] = value;
        }
        return { hid: getHid(record._hid), patch: changed };
    };
    const finish = (writes: Array<IPlannedWrite>): Array<IPlannedWrite> => writes.filter((write) => Object.keys(write.patch).length > 0);

    if (place.kind === "backlog" && !backlogByRank) {
        return finish(dragged.map((record) => changedOnly(record, fieldsOf(record))));
    }

    const groupKey = keys.groupKey ? groupValueOf(dragged[0][keys.groupKey]) : undefined;
    const { line, index, flat, flatAt } = place.kind === "backlog"
        ? backlogLineOf(rest, keys.rankKey, place.index)
        : dayLineOf(rest, keys, groupKey, place);

    const current = dragged.map((record) => rankOf(record, keys.rankKey));
    const ranks = ranksFit(line, index, current) ? current : ranksAt(line, index, dragged.length, step);
    if (ranks) {
        return finish(dragged.map((record, i) => changedOnly(record, { ...fieldsOf(record), [keys.rankKey]: ranks[i] })));
    }

    // number again: all cards of the target in shown order, the dragged ones at the drop place
    const ordered = [...flat.slice(0, flatAt), ...dragged, ...flat.slice(flatAt)];
    const newRanks = new Map(renumber(ordered.map((record) => ({ hid: getHid(record._hid), rank: rankOf(record, keys.rankKey) })), step)
        .map((entry) => [entry.hid, entry.rank]));
    const rankPatch = (record: R): Record<string, unknown> => {
        const rank = newRanks.get(getHid(record._hid));
        return rank === undefined ? {} : { [keys.rankKey]: rank };
    };
    return finish([
        ...dragged.map((record) => changedOnly(record, { ...fieldsOf(record), ...rankPatch(record) })),
        ...flat.map((record) => changedOnly(record, rankPatch(record))),
    ]);
}
