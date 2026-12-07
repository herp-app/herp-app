import type { IValues } from "herp-types";
import type { IPendingWrite } from "../writes/pendingWrites";
import { getHid } from "../../../utils/helper";
import { applyPending } from "../writes/pendingWrites";
import { layoutDay } from "./plannerLayout";

/**
 * @file The records a planner shows. The planner loads two lists, the window (records with a date)
 * and the backlog (records without). The pending writes of its drops (useViewWrites) lay over both,
 * so a card moves between the days and the backlog at once.
 */

/** The loaded records of the window and the backlog, each record once. The window copy wins. */
export function loadedRecordsOf<R extends IValues>(window: ReadonlyArray<R>, backlog: ReadonlyArray<R>): Array<R> {
    const seen = new Set<string>();
    const records: Array<R> = [];
    for (const record of [...window, ...backlog]) {
        const hid = getHid(record._hid);
        if (seen.has(hid)) continue;
        seen.add(hid);
        records.push(record);
    }
    return records;
}

const hasDay = (value: unknown): boolean => value !== undefined && value !== null && value !== "";

/**
 * The records the planner shows: the pending writes over the loaded records, a record with a date
 * in the window and one without in the backlog. A backlog in rank order is sorted by the rank again.
 * A backlog with its own sort keeps its order, and a card that moved into it comes first. Without a
 * pending write both lists stay the same objects.
 */
export function shownRecordsOf<R extends IValues>(
    window: ReadonlyArray<R>,
    backlog: ReadonlyArray<R>,
    pending: ReadonlyArray<IPendingWrite>,
    keys: { dateKey: string; rankKey: string },
    backlogByRank: boolean,
): { window: Array<R>; backlog: Array<R> } {
    if (pending.length === 0) return { window: window as Array<R>, backlog: backlog as Array<R> };
    const shown = applyPending(loadedRecordsOf(window, backlog), pending);
    const undated = shown.filter((record) => !hasDay(record[keys.dateKey]));
    return {
        window: shown.filter((record) => hasDay(record[keys.dateKey])),
        backlog: backlogByRank
            ? layoutDay(undated, { rankKey: keys.rankKey }).map((entry) => (entry as { record: R }).record)
            : undated,
    };
}
