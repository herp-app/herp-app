import type { IFilter, IValues, IViewPlannerBacklog } from "herp-types";
import type { ErrorResponse } from "../../../utils/queryErrorNotification";
import type { IWindowChunk } from "../window/windowChunks";
import type { IPlannerSetup } from "./plannerKeys";
import type { IPlannerDateWindow } from "./plannerQuery";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useAtomValue } from "jotai";
import { getHid } from "../../../utils/helper";
import { mergeFilters } from "../../filter/mergeFilters";
import useEntityArrival from "../useEntityArrival";
import { viewRequestPathAtom, viewSendableQueryAtom } from "../ViewContext";
import { useWindowQuery } from "../window/useWindowQuery";
import { usePagedListQuery } from "../window/usePagedListQuery";
import { useHeldRecords } from "../window/useHeldRecords";
import { backlogFilterOf, backlogSortOf, rankSortOf } from "./plannerQuery";

/**
 * @file Loads the records of a planner's main entity: the cards of the day window and the backlog.
 * The view provider resolved the filters once (view filter, placement filter, live filter, q) and
 * publishes them in viewSendableQueryAtom. The planner takes them from there and ignores the sort of
 * the view. The window loads in chunks sorted by the rank, the backlog asks for a missing date and
 * loads page by page with its own sort. Both keep their last records while new keys load, so a new
 * filter or q does not blink. The backlog keeps its last total with them. A stalled wait shows nothing. Nothing loads without a date window,
 * which is the case while the tenant zone of a date field is not known yet. Both lists listen to the
 * content events of the entity. An update of a shown card (a drop) loads once at once, every other
 * create, update or delete loads after the short wait. Such a live load goes through the arrival
 * gate of the planner, which holds it while own drops are written (usePlannerWrites).
 */

const QUIET_FORBIDDEN = [403];

export interface IPlannerRecordsInput {
    setup: IPlannerSetup;
    /** How the window loads and reads the date field. Undefined sends nothing (the zone is not known yet). */
    dateWindow: IPlannerDateWindow | undefined;
    backlog?: IViewPlannerBacklog;
    /** Keys the list requests populate, e.g. a reference group field. */
    populate?: Array<string>;
    /** Lets a live load through, or holds it while own writes run. Without it every live load goes. */
    arrivalGate?: { through: (load: () => Promise<void>) => Promise<void> };
}

export interface IPlannerRecords {
    /** The records of the chunks the window touches. Records outside the shown days are not cut here. */
    window: Array<IValues>;
    /** The loaded backlog records, in the backlog order. */
    backlog: Array<IValues>;
    /** The backlog is shown and loads. It is on unless backlog.enabled is false. */
    backlogEnabled: boolean;
    /** The backlog shows the rank order, so a drop ranks between its neighbours. */
    backlogByRank: boolean;
    /** The number of backlog records on the server. While a new list loads, the total of the held cards. */
    backlogTotal: number;
    backlogHasMore: boolean;
    loadMoreBacklog: () => void;
    /** True while answers of the window are missing. False while stalled. */
    windowLoading: boolean;
    /** True while a page of the backlog is missing, also a further page. False while stalled or off. */
    backlogLoading: boolean;
    /** The single UTC days with more matches than one request returns. */
    overflow: Array<IWindowChunk>;
    /** The first error of the window or the backlog. A 403 is quiet. */
    error?: ErrorResponse;
    /** The context wait is longer than its grace period, the planner shows no cards. */
    stalled: boolean;
    /** Loads the window and the backlog again. */
    refetch: () => Promise<void>;
}

const NO_RECORDS: Array<IValues> = [];

export function usePlannerRecords({ setup, dateWindow, backlog: backlogConfig, populate, arrivalGate }: IPlannerRecordsInput): IPlannerRecords {
    const requestPath = useAtomValue(viewRequestPathAtom);
    const main = useAtomValue(viewSendableQueryAtom);
    const query = main.query;
    const canSend = !!query && !main.blocked && !!dateWindow;
    const { dateKey, rankKey } = setup.keys;

    const rankSort = useMemo(() => rankSortOf(rankKey), [rankKey]);
    // a window without a date window never loads, the dates only fill its type
    const windowQuery = useWindowQuery({
        requestPath,
        filter: query?.filter,
        q: query?.q,
        window: dateWindow?.window ?? { start: new Date(0), end: new Date(0) },
        rangeFilter: dateWindow?.rangeFilter ?? (() => ({ _hid: "", fields: {} })),
        sort: rankSort,
        populate,
        enabled: canSend,
        quietStatuses: QUIET_FORBIDDEN,
    });

    const backlogEnabled = backlogConfig?.enabled !== false;
    const backlogSort = useMemo(() => backlogSortOf(backlogConfig?.sort, rankKey), [backlogConfig?.sort, rankKey]);
    const backlogFilter = useMemo<IFilter | undefined>(() => mergeFilters(query?.filter, backlogFilterOf(dateKey)), [query?.filter, dateKey]);
    const backlogQuery = usePagedListQuery({
        requestPath,
        filter: backlogFilter,
        q: query?.q,
        sort: backlogSort.sort,
        populate,
        enabled: canSend && backlogEnabled,
        quietStatuses: QUIET_FORBIDDEN,
    });

    // A stalled wait shows no cards, they belong to a filter the view no longer has. An empty list
    // that does not load ends the hold.
    const stalled = main.stalled;
    const windowLoading = !stalled && (!canSend || windowQuery.isLoading);
    const backlogLoading = !stalled && backlogEnabled && (!canSend || backlogQuery.isLoading);
    const window = useHeldRecords(stalled ? NO_RECORDS : windowQuery.records, windowLoading, requestPath);
    const heldBacklog = useHeldRecords(stalled || !backlogEnabled ? NO_RECORDS : backlogQuery.records, backlogLoading, requestPath);
    const backlog = backlogEnabled ? heldBacklog : NO_RECORDS;
    // a new list key has no total yet, so the total is held with the cards
    const backlogTotal = useHeldTotal(backlogEnabled ? backlogQuery.total : 0, backlogLoading, requestPath);

    // The arrival needs to know which records the planner shows. A ref, so the check stays the same.
    const shown = useRef<Set<string>>(new Set());
    useEffect(() => {
        shown.current = new Set([...window, ...backlog].map((record) => getHid(record._hid)));
    }, [window, backlog]);
    const showsRecord = useCallback((hid: string): boolean => shown.current.has(hid), []);
    const refetchWindow = windowQuery.refetch;
    const refetchBacklog = backlogQuery.refetch;
    const refetch = useCallback(async () => {
        await Promise.all([refetchWindow(), refetchBacklog()]);
    }, [refetchWindow, refetchBacklog]);
    const liveLoad = useCallback(() => (arrivalGate ? arrivalGate.through(refetch) : refetch()), [arrivalGate, refetch]);
    // A drop moves a card to another day, so every update counts. A drop of a shown card loads once.
    useEntityArrival(requestPath, liveLoad, {
        showsRecord,
        refetchOnUpdate: true,
        onceForShown: true,
        canLoad: canSend,
        blocked: main.blocked,
    });

    const error = windowQuery.error ?? (backlogEnabled ? backlogQuery.error : undefined);
    return useMemo(() => ({
        window,
        backlog,
        backlogEnabled,
        backlogByRank: backlogSort.byRank,
        backlogTotal,
        backlogHasMore: backlogEnabled && backlogQuery.hasMore,
        loadMoreBacklog: backlogQuery.loadMore,
        windowLoading,
        backlogLoading,
        overflow: windowQuery.overflow,
        error,
        stalled,
        refetch,
    }), [
        window, backlog, backlogEnabled, backlogSort.byRank, backlogTotal, backlogQuery.hasMore, backlogQuery.loadMore,
        windowLoading, backlogLoading, windowQuery.overflow, error, stalled, refetch,
    ]);
}

/**
 * Keeps the last total that was not loading while `isLoading` is true, like useHeldRecords keeps the
 * records. A new list key gives a total of 0 until its first page answers. A new `resetKey` drops it.
 */
function useHeldTotal(total: number, isLoading: boolean, resetKey: string | undefined): number {
    // Like useHeldRecords, the ref is written during render. The value only depends on the inputs.
    const held = useRef<{ resetKey?: string; total: number } | undefined>(undefined);
    if (!isLoading) held.current = { resetKey, total };
    else if (held.current && held.current.resetKey !== resetKey) held.current = undefined;
    return held.current?.total ?? total;
}
