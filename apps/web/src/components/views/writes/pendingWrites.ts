import type { IValues } from "herp-types";
import { getHid } from "../../../utils/helper";

/**
 * @file The pending writes of a view (planner, calendar). The records live in the caches of the
 * queries, not in the view state. So a change by the person (a drop, a resize) keeps its writes in
 * a list and lays them over the loaded records, and the record shows on its new place at once. The
 * content event goes out before the api answers, so a write stays until the api said yes and a load
 * shows its values, or until every source of the view has loaded again after the yes. Then the
 * record can not jump back or flash away for a moment, also not when it moves between two lists that
 * load one after the other. A failed write is taken out of the list again (roll back). A loaded value
 * shows a write by sameFieldValue: moments by their moment, local times (without a zone) as text, so
 * the zone of the browser never changes the result. No React here.
 */

/** One write a view plans: the record and the fields it gets. null empties a field. */
export interface IPlannedWrite {
    hid: string;
    patch: Record<string, unknown>;
}

/** One planned write that is not yet shown by a load. */
export interface IPendingWrite {
    /** Tells two writes of the same record apart, for the answer and for a roll back. */
    id: string;
    hid: string;
    /** The fields the write sets. null empties a field. */
    patch: Record<string, unknown>;
    /** The moment (ms) the api answered with success, undefined while it has not. Then the write waits only for a load. */
    acknowledgedAt?: number;
}

/** ISO text with a date, a time and a zone (Z or an offset), like the api sends a date field. */
const MOMENT = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i;

/** A local time without a zone, like the start of a date range: the day, hours and minutes, then maybe seconds and a part of a second. */
const LOCAL_TIME = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(?::(\d{2})(?:\.(\d+))?)?$/;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The text of a local time with seconds, so "14:00" and "14:00:00.000" give the same text. Undefined
 * when the text is no local time.
 */
function localTimeKey(text: string): string | undefined {
    const match = LOCAL_TIME.exec(text);
    if (!match) return undefined;
    const fraction = (match[3] ?? "").replace(/0+$/, "");
    return `${match[1]}:${match[2] ?? "00"}${fraction ? `.${fraction}` : ""}`;
}

/**
 * Whether a loaded value shows the value of a write. null means empty, so a missing value, null and
 * "" show it. Two date times with a zone (Z or an offset) are the same moment even when their text
 * differs (milliseconds, offset). A local time without a zone (the start of a date range) is compared
 * as text, only missing seconds count as zero seconds, so the zone of the browser does not matter.
 * A day, a local time and a moment are never the same. An object (like a date range) is shown when
 * every key of the wanted object shows in the loaded one, by the same rules. Keys only the loaded
 * object has (the derived start and end of a date range) do not matter. Other texts, like a time
 * zone, must be equal. Two lists must have the same length and show each other item by item.
 */
export function sameFieldValue(loaded: unknown, wanted: unknown): boolean {
    if (wanted === null) return loaded === undefined || loaded === null || loaded === "";
    if (loaded === wanted) return true;
    if (Array.isArray(wanted)) {
        return Array.isArray(loaded) && loaded.length === wanted.length
            && wanted.every((item, index) => sameFieldValue(loaded[index], item));
    }
    if (isPlainObject(wanted)) {
        return isPlainObject(loaded) && Object.entries(wanted).every(([key, value]) => sameFieldValue(loaded[key], value));
    }
    if (typeof loaded !== "string" || typeof wanted !== "string") return false;
    if (MOMENT.test(loaded) && MOMENT.test(wanted)) {
        const moment = Date.parse(wanted);
        return !Number.isNaN(moment) && Date.parse(loaded) === moment;
    }
    const localKey = localTimeKey(wanted);
    return localKey !== undefined && localTimeKey(loaded) === localKey;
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
