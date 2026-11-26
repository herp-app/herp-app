import type { IValues } from "herp-types";
import { getHid } from "../../../utils/helper";

/**
 * @file The pending writes of a planner. The records live in the caches of the chunk queries, not
 * in the view state. So a drop keeps its writes in a list and lays them over the loaded records,
 * and the card shows on its new place at once. The content event goes out before the api answers,
 * so a write stays until the api said yes and a load shows its values, or until every source (all
 * window chunks and the backlog) has loaded again after the yes. Then the card can not jump back or
 * flash away for a moment, also not when it moves between two lists that load one after the other.
 * A failed write is taken out of the list again (roll back). No React here.
 */

/** One write of a drop that is not yet shown by a load. */
export interface IPendingWrite {
    /** Tells two writes of the same record apart, for the answer and for a roll back. */
    id: string;
    hid: string;
    /** The fields the write sets. null empties a field. */
    patch: Record<string, unknown>;
    /** The moment (ms) the api answered with success, undefined while it has not. Then the write waits only for a load. */
    acknowledgedAt?: number;
}

/** ISO text with a date and a time, like the api sends a date field. */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;

/**
 * Whether a loaded value shows the value of a write. null means empty, so a missing value, null and
 * "" show it. Two date times are the same moment even when their text differs (milliseconds, offset).
 * A day and a date time are never the same.
 */
export function sameFieldValue(loaded: unknown, wanted: unknown): boolean {
    if (wanted === null) return loaded === undefined || loaded === null || loaded === "";
    if (loaded === wanted) return true;
    if (typeof loaded !== "string" || typeof wanted !== "string") return false;
    if (!DATE_TIME.test(loaded) || !DATE_TIME.test(wanted)) return false;
    const moment = Date.parse(wanted);
    return !Number.isNaN(moment) && Date.parse(loaded) === moment;
}

/**
 * The records with the pending writes laid over them. Later writes of a record win. A record without
 * a write and the list without any hit stay the same objects, so a memo does not run again.
 */
export function applyPending<R extends IValues>(records: ReadonlyArray<R>, pending: ReadonlyArray<IPendingWrite>): Array<R> {
    if (pending.length === 0) return records as Array<R>;
    const patches = new Map<string, Record<string, unknown>>();
    for (const write of pending) patches.set(write.hid, { ...patches.get(write.hid), ...write.patch });
    let changed = false;
    const shown = records.map((record) => {
        const patch = patches.get(getHid(record._hid));
        if (!patch) return record;
        changed = true;
        const next: Record<string, unknown> = { ...record };
        for (const [key, value] of Object.entries(patch)) {
            if (value === null) delete next[key];
            else next[key] = value;
        }
        return next as R;
    });
    return changed ? shown : records as Array<R>;
}

/**
 * The writes still pending after a load. An answered write is done when the load shows all its
 * values. It is also done when every source started a load after the answer (`loadedSince` is later
 * than `acknowledgedAt`), because such a load shows the saved state. That covers a record that left
 * the window and a record another writer changed. A record that is in no list is not enough, the
 * list it moves to may not have loaded yet. The same list comes back when no write is done.
 * @param loadedSince the moment (ms) from which every source has a finished load that started then or later
 */
export function stillPending(records: ReadonlyArray<IValues>, pending: ReadonlyArray<IPendingWrite>, loadedSince?: number): Array<IPendingWrite> {
    if (pending.length === 0) return pending as Array<IPendingWrite>;
    const loaded = new Map<string, IValues>(records.map((record) => [getHid(record._hid), record]));
    const left = pending.filter((write) => {
        if (write.acknowledgedAt === undefined) return true;
        if (loadedSince !== undefined && loadedSince > write.acknowledgedAt) return false;
        const record = loaded.get(write.hid);
        if (!record) return true;
        return !Object.entries(write.patch).every(([key, value]) => sameFieldValue(record[key], value));
    });
    return left.length === pending.length ? pending as Array<IPendingWrite> : left;
}
