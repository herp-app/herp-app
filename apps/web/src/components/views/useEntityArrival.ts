import { useEffect, useRef } from "react";
import useSystemEvents from "../../utils/socket/useSystemEvents";

/**
 * @file Loads a list again when records of its entity are created, changed or deleted somewhere
 * else. That can be another tab, the API or a workflow. An update or a delete of a record the
 * caller shows loads at once. Other events load after a short random wait, so the open views of
 * many clients do not ask the core at the same moment. A view can call the hook several times, once
 * per path. A calendar calls it for each source, a planner for its records and for its capacity limits.
 * Planner and calendar set `onceForShown`: a drop of a card is an update of a shown record, and it
 * loads all their chunks, so it should load them once and not again after the wait.
 */

/** Shortest wait before a view loads again after a record of its entity arrived or went away.
 *  Keep it at least the staleTime of useContent, so a blocked caller loses no record. */
export const ARRIVAL_REFETCH_MIN_MS = 1000;
/** Longest wait before a view loads again after a record of its entity arrived or went away. */
export const ARRIVAL_REFETCH_MAX_MS = 3000;

/** How long a view waits before it loads again after a record of its entity arrived or went away, in whole
 *  milliseconds from ARRIVAL_REFETCH_MIN_MS to ARRIVAL_REFETCH_MAX_MS. It is random, so the open
 *  views of many clients do not ask the core at the same moment. `random` gives a number from 0
 *  to 1, like Math.random. */
export function arrivalRefetchDelay(random: () => number = Math.random): number {
    return Math.round(ARRIVAL_REFETCH_MIN_MS + random() * (ARRIVAL_REFETCH_MAX_MS - ARRIVAL_REFETCH_MIN_MS));
}

export interface IEntityArrivalOptions {
    /** Tells if the caller shows the record with this hid right now. Without it the caller shows no record. */
    showsRecord?: (hid: string) => boolean;
    /** Load again after every update of a record of the entity, also of a record the caller does not show. */
    refetchOnUpdate?: boolean;
    /** The caller has a fixed filter. An update can move a record into it, so an update of a record
     *  the caller does not show loads again after the wait. It is not read with `refetchOnUpdate`,
     *  because that loads after every update anyway. */
    hasFixedFilter?: boolean;
    /** False while the caller has nothing it could load again, for example no query yet. An event
     *  then starts no wait, and a running wait ends without a load. Default true. */
    canLoad?: boolean;
    /** True while the caller waits for a context value. The hook reads it when the wait is over and
     *  then loads nothing. Default false. */
    blocked?: boolean;
    /** An update of a record the caller shows loads at once only, not again after the wait. It
     *  matters with `refetchOnUpdate`. Planner and calendar set it. Default false. */
    onceForShown?: boolean;
}

/**
 * Listens to the content events of the entity behind `requestPath` (`content/<bundle name>/<entity>`)
 * and calls `refetch` when the list may have changed. The source of a content event carries the
 * bundle name, so the path must carry it too (see contentPathOf). A path with a bundle hid hears
 * nothing.
 * - An update or a delete of a record the caller shows loads at once.
 * - A create, and a delete of a record the caller does not show, load after the random wait. The
 *   total and the rows of the next page move.
 * - An update of a record the caller does not show loads after the wait only with
 *   `refetchOnUpdate` or `hasFixedFilter`. With `refetchOnUpdate` an update of a shown record loads
 *   after the wait as well, but not with `onceForShown`. With `hasFixedFilter` it does not, it
 *   already loaded at once.
 * - More events during the wait give no second load.
 * - A caller that cannot load starts no wait. A caller that cannot load or is blocked when the
 *   wait is over loads nothing. The record of a blocked caller is not lost. The wait is never
 *   shorter than the staleTime of useContent, so React Query loads the list again when the context
 *   value comes back.
 * - A running wait ends without a load when the path changes or goes away, and on unmount. It
 *   belongs to the entity of the old path.
 * The hook calls the `refetch` of the latest render.
 */
export default function useEntityArrival(requestPath: string | undefined, refetch: () => unknown, options: IEntityArrivalOptions = {}): void {
    const { showsRecord, refetchOnUpdate, hasFixedFilter, canLoad = true, blocked = false, onceForShown = false } = options;
    const shows = (hid: unknown): boolean => typeof hid === "string" && !!showsRecord?.(hid);

    // The timer reads the callback and the gate of the latest render, not of the render that started it.
    const latestRefetch = useRef(refetch);
    latestRefetch.current = refetch;
    const latestBlocked = useRef(blocked);
    latestBlocked.current = blocked;
    const latestCanLoad = useRef(canLoad);
    latestCanLoad.current = canLoad;

    const [, bundle, entity] = (requestPath ?? "").split("/");

    // A new path or an unmount drops the running wait. No event of the new path started it.
    const arrivalRefetch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => {
        clearTimeout(arrivalRefetch.current);
        arrivalRefetch.current = undefined;
    }, [bundle, entity]);

    // An update or a delete of a record the caller shows loads the list again at once.
    useSystemEvents(["content"], ["update", "delete"], (event) => {
        if (shows(event.payload?.content)) {
            latestRefetch.current();
        }
    });

    useSystemEvents(["content", bundle ?? "", entity ?? ""], ["create", "update", "delete"], (event) => {
        if (event.action === "update" && !refetchOnUpdate) {
            if (!hasFixedFilter || shows(event.payload?.content)) return;
        }
        // The row listener above loaded it already.
        if (event.action === "delete" && shows(event.payload?.content)) return;
        if (event.action === "update" && onceForShown && shows(event.payload?.content)) return;
        if (!bundle || !canLoad || arrivalRefetch.current) return;
        arrivalRefetch.current = setTimeout(() => {
            arrivalRefetch.current = undefined;
            if (!latestBlocked.current && latestCanLoad.current) {
                void latestRefetch.current();
            }
        }, arrivalRefetchDelay());
    });
}
