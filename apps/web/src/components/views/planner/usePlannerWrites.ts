import type { IValues } from "herp-types";
import type { IPlannedWrite } from "./plannerDrop";
import type { IPendingWrite } from "./pendingWrites";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import axios from "axios";
import Config from "../../../Config";
import useSystemEvents from "../../../utils/socket/useSystemEvents";
import { getHid } from "../../../utils/helper";
import { applyPending, sameFieldValue, stillPending } from "./pendingWrites";
import { layoutDay } from "./plannerLayout";

/**
 * @file Writes the drops of a planner. Every write is one PUT of only the changed fields to the
 * content path of the record. The writes show at once as pending writes over the loaded records.
 * The writes of a drop (a group, or a new numbering of a day) go one after another and stop at the
 * first failure. A failure takes back the failed write, the writes after it and every drop that
 * waits, and the planner shows an inline hint. The interceptor already logs server errors, so this
 * adds no log entry. A field the person may not change answers 200 with the old value, so every
 * answer is compared with what was sent.
 *
 * Own writes start content events, and the live load of the planner (useEntityArrival) would load
 * after each of them. So while writes run the arrival gate only marks that a load is wanted. After
 * the last write the hook waits for the echo events of its writes (at most `echoWaitMs`), then loads
 * once. A late echo would load a second time otherwise. A live load that is wanted during that load
 * runs once after it. A pending write ends when a load shows its values, or when a load started
 * after its answer (stillPending). shownRecordsOf lays the pending writes over the loaded records,
 * so a card moves between the days and the backlog at once.
 */

/** The longest wait for the echo events of own writes before the planner loads. */
export const PLANNER_ECHO_WAIT_MS = 1000;

/** Why a drop was taken back: a field or record the person may not change, a record that is gone, or another error. */
export type PlannerWriteFailure = "denied" | "missing" | "failed";

/** Lets the live load of the planner through, or holds it while own writes run. */
export interface IPlannerArrivalGate {
    /** Loads now. While a hold lasts it only marks that a load is wanted. */
    through: (load: () => Promise<void>) => Promise<void>;
    /** Starts a hold and forgets a wanted load. */
    hold: () => void;
    /** Ends the hold. True when a load was wanted while it lasted. */
    release: () => boolean;
}

/** A gate for the live load of a planner. The planner hands it to its records and to its writes. */
export function useArrivalGate(): IPlannerArrivalGate {
    const state = useRef({ held: false, wanted: false });
    return useMemo<IPlannerArrivalGate>(() => ({
        through: async (load) => {
            if (state.current.held) {
                state.current.wanted = true;
                return;
            }
            await load();
        },
        hold: () => {
            state.current = { held: true, wanted: false };
        },
        release: () => {
            const wanted = state.current.wanted;
            state.current = { held: false, wanted: false };
            return wanted;
        },
    }), []);
}

export interface IPlannerWritesInput {
    /** `content/<bundle name>/<entity>`. Empty while the bundle name is not known. */
    contentPath: string;
    gate: IPlannerArrivalGate;
    /** Loads all records of the planner again. */
    load: () => Promise<void>;
    /** The loaded records without the pending writes. A pending write ends once they show it. */
    loaded: ReadonlyArray<IValues>;
    echoWaitMs?: number;
}

export interface IPlannerWrites {
    /** The writes not yet shown by a load, in the order of the drops. */
    pending: ReadonlyArray<IPendingWrite>;
    /** True while writes run or the load after them. */
    busy: boolean;
    /** Why the last drop was taken back. A new drop clears it. */
    failure?: PlannerWriteFailure;
    dismissFailure: () => void;
    /** Shows the writes of a drop at once and sends them after the drops before. */
    write: (writes: ReadonlyArray<IPlannedWrite>) => void;
}

/** True when the answer of the api has every value that was sent. A false pin may come back empty. */
function answerShows(answer: unknown, patch: Record<string, unknown>): boolean {
    if (!answer || typeof answer !== "object") return false;
    const record = answer as Record<string, unknown>;
    return Object.entries(patch).every(([key, value]) => (value === false
        ? record[key] === false || record[key] === undefined || record[key] === null
        : sameFieldValue(record[key], value)));
}

function failureOf(error: unknown): PlannerWriteFailure {
    const status = (error as { response?: { status?: unknown } } | undefined)?.response?.status;
    if (status === 404) return "missing";
    if (status === 403) return "denied";
    return "failed";
}

const nextTask = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

export function usePlannerWrites({ contentPath, gate, load, loaded, echoWaitMs = PLANNER_ECHO_WAIT_MS }: IPlannerWritesInput): IPlannerWrites {
    const [pending, setPending] = useState<ReadonlyArray<IPendingWrite>>([]);
    const [busy, setBusy] = useState(false);
    const [failure, setFailure] = useState<PlannerWriteFailure>();
    const [loadedSince, setLoadedSince] = useState<number>();

    // The runner reads the values of the latest render.
    const latest = useRef({ contentPath, load, echoWaitMs, gate });
    latest.current = { contentPath, load, echoWaitMs, gate };

    const queue = useRef<Array<Array<IPendingWrite>>>([]);
    const running = useRef(false);
    const mounted = useRef(true);
    const writeCount = useRef(0);
    // the moments of answers and loads always rise, also inside one millisecond
    const clock = useRef(0);
    const now = (): number => {
        clock.current = Math.max(Date.now(), clock.current + 1);
        return clock.current;
    };

    // The echoes of own writes: answered writes and heard events per record, and the wait for them.
    const answered = useRef(new Map<string, number>());
    const heard = useRef(new Map<string, number>());
    const echoWait = useRef<(() => void) | undefined>(undefined);
    const echoesHeard = (): boolean => [...answered.current].every(([hid, count]) => (heard.current.get(hid) ?? 0) >= count);

    const [, bundle, entity] = contentPath.split("/");
    useSystemEvents(["content", bundle ?? "", entity ?? ""], ["update"], (event) => {
        const hid = event.payload?.content;
        if (!running.current || typeof hid !== "string") return;
        heard.current.set(hid, (heard.current.get(hid) ?? 0) + 1);
        echoWait.current?.();
    });

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            echoWait.current?.();
        };
    }, []);

    const waitForEchoes = (ms: number): Promise<void> => new Promise((resolve) => {
        if (echoesHeard()) {
            resolve();
            return;
        }
        const finish = () => {
            clearTimeout(timer);
            echoWait.current = undefined;
            resolve();
        };
        const timer = setTimeout(finish, ms);
        echoWait.current = () => {
            if (echoesHeard() || !mounted.current) finish();
        };
    });

    /** Sends the writes of one drop. Gives the index of the first failed write, undefined when all went. */
    const send = async (writes: ReadonlyArray<IPendingWrite>): Promise<number | undefined> => {
        for (let index = 0; index < writes.length; index++) {
            const write = writes[index];
            try {
                const answer = await axios.put(`${Config.backend_uri}/${latest.current.contentPath}/${write.hid}`, write.patch);
                // the api took the write, so an echo may come, also for a refused field
                answered.current.set(write.hid, (answered.current.get(write.hid) ?? 0) + 1);
                if (!answerShows(answer?.data, write.patch)) {
                    setFailure("denied");
                    return index;
                }
                const acknowledgedAt = now();
                setPending((list) => list.map((item) => (item.id === write.id ? { ...item, acknowledgedAt } : item)));
            } catch (error) {
                setFailure(failureOf(error));
                return index;
            }
        }
        return undefined;
    };

    const drain = async (): Promise<void> => {
        running.current = true;
        setBusy(true);
        latest.current.gate.hold();
        for (;;) {
            while (queue.current.length > 0) {
                const writes = queue.current.shift() ?? [];
                const failedAt = await send(writes);
                if (failedAt !== undefined) {
                    // the drops that wait were planned on top of this one, they go too
                    const dropped = new Set([...writes.slice(failedAt), ...queue.current.flat()].map((write) => write.id));
                    queue.current = [];
                    setPending((list) => list.filter((write) => !dropped.has(write.id)));
                }
            }
            if (!mounted.current) break;
            await waitForEchoes(latest.current.echoWaitMs);
            if (queue.current.length > 0) continue;
            // a load wanted until now is part of this load
            latest.current.gate.hold();
            const since = now();
            await latest.current.load();
            // react-query hands the new records to the planner after its promise, wait for that render
            await nextTask();
            setLoadedSince(since);
            if (queue.current.length === 0 || !mounted.current) break;
        }
        answered.current.clear();
        heard.current.clear();
        running.current = false;
        setBusy(false);
        if (latest.current.gate.release() && mounted.current) void latest.current.gate.through(latest.current.load);
    };

    const write = useCallback((writes: ReadonlyArray<IPlannedWrite>) => {
        setFailure(undefined);
        if (writes.length === 0) return;
        const items = writes.map((item) => ({ id: `write-${++writeCount.current}`, hid: item.hid, patch: item.patch }));
        setPending((list) => [...list, ...items]);
        queue.current.push(items);
        if (!running.current) void drain();
    // drain reads everything it needs from refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // A write ends when a load shows it, or when a load started after its answer.
    useEffect(() => {
        setPending((list) => stillPending(loaded, list, loadedSince));
    }, [loaded, loadedSince]);

    const dismissFailure = useCallback(() => setFailure(undefined), []);

    return useMemo(() => ({ pending, busy, failure, dismissFailure, write }), [pending, busy, failure, dismissFailure, write]);
}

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
