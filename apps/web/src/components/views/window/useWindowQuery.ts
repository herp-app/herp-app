import type { UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { IFilter, IListResponse, IListSort, IValues } from "herp-types";
import type { ErrorResponse } from "../../../utils/queryErrorNotification";
import type { IWindowChunk, IWindowRange } from "./windowChunks";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import isEqual from "lodash/isEqual";
import { useDataContextHid } from "../../../app/dataContext/DataContext";
import { CONTENT_CACHE_TIME, CONTENT_STALE_TIME, contentListQueryKey } from "../../../utils/useContent";
import { holdsQuietAnswer, retryUnlessQuiet } from "../../../utils/quietStatuses";
import { mergeFilters } from "../../filter/mergeFilters";
import { andBranch } from "../viewQueryHelpers";
import {
    WINDOW_CHUNK_LIMIT,
    halveChunk,
    isWindowTooLong,
    leafChunksOf,
    loadRangeOf,
    mergeChunkRecords,
    monthChunksOf,
    neighbourChunksOf,
} from "./windowChunks";

/**
 * @file Loads the records of a time window for planner and calendar. They have no pager, so the
 * records load in chunks of one UTC month (see windowChunks.ts). The months of the window load first,
 * then the month before and after in the background. A chunk with more matches than the api returns
 * loads as two halves instead, down to single days. The hook keeps watching a split chunk, so the
 * cache keeps the split while the hook is mounted. Every chunk uses the query key of `useContent`,
 * with the search text q, so the default query function of the app loads it and both share the
 * cache. The file also holds the query options, the error with its quiet hold (useListError) and
 * small helpers that usePagedListQuery shares.
 *
 * A quiet answer (like 403, no read right) is an answer for the whole path, not for one month. So
 * the hook keeps a quiet error while the window moves to new months or a refetch asks again, and
 * it does not count as loading then. A chunk whose quiet answer is still in the cache does not ask
 * again on mount. Only a refetch asks again. This is the same rule as in useConfiguration.
 *
 * Months and days are UTC. A view in a zone east of UTC (Berlin) whose window starts on the 1st of
 * a month starts on the evening before in UTC. So the window touches the UTC month before as well,
 * and that month loads in the first step. This is correct, the one-day margin of a month covers it.
 *
 * A new filter, q, sort, populate or path gives new keys for every chunk. Then records is empty
 * and isLoading true until the new answers come. The hook does not keep the old records. A caller
 * that should not blink keeps its last records while isLoading is true.
 *
 * Calendar sources and planner capacities come from the config, so their number is not fixed, and
 * hooks can not be called in a loop. Use one child component per source, keyed by the source key.
 * It calls useMergedViewFilter, useWindowQuery and useEntityArrival and reports
 * { records, isLoading, overflow, error, windowTooLong } up in an effect, and undefined when it
 * unmounts. The parent counts a source without a report as loading, or the first frame shows an
 * empty calendar. It hides a source whose error is quiet (isQuietError of utils/quietStatuses).
 */

export interface IWindowQueryInput {
    /** The list endpoint, `content/<bundle name>/<entity>`. Without it nothing loads. */
    requestPath?: string;
    /** The filter of the view, already merged and resolved by the caller. */
    filter?: IFilter;
    /** The search text. It is part of every chunk key, so a new text loads again and forgets the splits. */
    q?: string;
    /** The time range the view shows. The end is not part of it. At most 24 months, see windowTooLong. */
    window: IWindowRange;
    /**
     * Gives the filter condition for one load range. The caller knows its date fields. The hook adds
     * it under `$and`, so it never replaces a condition of `filter` on the same field.
     */
    rangeFilter: (range: IWindowRange) => IFilter;
    sort?: IListSort;
    populate?: Array<string>;
    /**
     * False sends no request. Default true. Records already in the cache are still returned, so a
     * blocked filter keeps its old rows. A calendar drops the records of a source it switched off.
     */
    enabled?: boolean;
    /**
     * Statuses that are an expected answer, like 403 for a calendar source without read right
     * (plan 5.2). Every chunk names them in its meta, so the system log bar leaves them out and they
     * are not retried. After such an answer for a chunk of the window the neighbours do not load.
     */
    quietStatuses?: ReadonlyArray<number>;
}

export interface IWindowQueryResult<R extends IValues = IValues> {
    /** The records of the chunks the window touches, every record once. */
    records: Array<R>;
    /**
     * True until every chunk the window touches has its first answer. The neighbours do not count.
     * A refetch of a chunk with records does not count. A refetch of a chunk that failed without
     * records counts again, because react-query puts such a query back to loading. While the hook
     * gives a quiet error it is false, the answer is known.
     */
    isLoading: boolean;
    /**
     * The single days in the window with more matches than one request returns. Their records are
     * cut. These are UTC days, so the view shows the hint on every local day they overlap. The first
     * and the last day of a month load with the day next to them, so there two days count together.
     */
    overflow: Array<IWindowChunk>;
    /**
     * The first error of a chunk the window touches, in the order of the chunks. A neighbour gives
     * none. With a quiet 403 the user may not read the entity, and a calendar hides the source. A
     * quiet error stays while the chunks of the window load again, until one of them answers with
     * records or another error, or the path changes (see useListError).
     */
    error?: ErrorResponse;
    /** True when the window touches more than WINDOW_MONTH_LIMIT months. Such a window loads nothing. */
    windowTooLong: boolean;
    /** Loads every chunk of this hook again, for example on a live arrival. */
    refetch: () => Promise<void>;
}

interface IChunkRequest {
    chunk: IWindowChunk;
    queryKey: Array<string>;
    /** The window touches the chunk. Only these chunks give records, loading, overflow and error. */
    touched: boolean;
    enabled: boolean;
    /**
     * The window touches the chunk and the cache holds a quiet answer for it, so a mount does not ask
     * again. A neighbour loads only when the window has no quiet answer, so its own old quiet answer
     * is out of date and it asks again.
     */
    quietAnswer: boolean;
}

/** The part of a query result that useListError reads. */
type ListResultState = Pick<UseQueryResult<unknown, ErrorResponse>, "status" | "error">;

/** Gives back the value of the last render as long as `same` says nothing changed. */
export function useStable<T>(value: T, same: (previous: T, next: T) => boolean): T {
    const ref = useRef(value);
    if (!same(ref.current, value)) ref.current = value;
    return ref.current;
}

/** True when both lists hold the same items in the same order. */
export function sameItems<T>(previous: ReadonlyArray<T>, next: ReadonlyArray<T>): boolean {
    return previous.length === next.length && previous.every((item, index) => item === next[index]);
}

/** The list path with a leading slash, as `useContent` wants it. Undefined without a path. */
export function listPathOf(requestPath: string | undefined): string | undefined {
    if (!requestPath) return undefined;
    return requestPath.startsWith("/") ? requestPath : "/" + requestPath;
}

/** The quiet statuses as a new list for the meta, or undefined when there are none. */
export function quietListOf(quietStatuses: ReadonlyArray<number> | undefined): number[] | undefined {
    return quietStatuses && quietStatuses.length > 0 ? [...quietStatuses] : undefined;
}

/**
 * The options of one list request, the same as `useContent` uses: its cache times and the hid of
 * the data context as header. With quiet statuses the meta names them, and a quiet answer is not
 * retried. Without them the retry of the query client stays. When the cache already holds a quiet
 * answer for the key (`quietAnswer`), a mount does not ask again, like useConfiguration does. A
 * refetch still asks.
 */
export function listQueryOptions<R extends IValues>(
    queryKey: Array<string>,
    enabled: boolean,
    contextId: string,
    quietStatuses: number[] | undefined,
    quietAnswer = false,
): UseQueryOptions<IListResponse<R>, ErrorResponse> {
    return {
        queryKey,
        enabled,
        cacheTime: CONTENT_CACHE_TIME,
        staleTime: CONTENT_STALE_TIME,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
            ...(quietStatuses ? { quietStatuses } : {}),
        },
        ...(quietStatuses ? { retry: retryUnlessQuiet } : {}),
        ...(quietAnswer ? { retryOnMount: false, refetchOnMount: false } : {}),
    };
}

/**
 * The error of a list of query results: the first one that failed. A quiet error stays while the
 * queries load again, because a quiet answer (like 403, no read right) is for the whole path. Without
 * the hold every new key starts without error, and react-query puts a refetch of a failed query
 * without data back to loading and drops its error. So a calendar would show a hidden source again
 * on every month step. The hold ends when a query answers with data or with another error, when the
 * error is no longer quiet, or when the path changes. `quietAnswer` is true while the error is
 * quiet. Then the caller does not count the list as loading.
 */
export function useListError(
    results: ReadonlyArray<ListResultState>,
    quietStatuses: number[] | undefined,
    path: string | undefined,
): { error?: ErrorResponse; quietAnswer: boolean } {
    // The last error the list gave. It is given again only while it is quiet.
    const held = useRef<{ path?: string; error: ErrorResponse } | undefined>(undefined);
    const isQuiet = (error: ErrorResponse | undefined): boolean => holdsQuietAnswer({ status: "error", error }, quietStatuses);
    const current = results.find((result) => result.status === "error")?.error ?? undefined;
    if (current) held.current = { path, error: current };
    else if (held.current?.path !== path || results.some((result) => result.status === "success")) held.current = undefined;
    const error = current ?? (isQuiet(held.current?.error) ? held.current?.error : undefined);
    return { error, quietAnswer: isQuiet(error) };
}

function overlaps(chunk: IWindowRange, window: IWindowRange): boolean {
    return chunk.start.getTime() < window.end.getTime() && chunk.end.getTime() > window.start.getTime();
}

function lengthOf(range: IWindowRange): number {
    return range.end.getTime() - range.start.getTime();
}

/**
 * The chunks to split. A chunk is split when its answer in the cache has more matches than the
 * limit. The halves are checked the same way. So the cache remembers a split for as long as it keeps
 * the answer of the big chunk, and a new filter, q or path starts without splits. A chunk that failed
 * has no answer to cut, so a quiet 403 starts no halves.
 */
function splitChunksOf(chunks: ReadonlyArray<IWindowChunk>, isOverLimit: (chunk: IWindowChunk) => boolean): IWindowChunk[] {
    const split: IWindowChunk[] = [];
    const queue = [...chunks];
    for (let chunk = queue.shift(); chunk; chunk = queue.shift()) {
        const halves = isOverLimit(chunk) ? halveChunk(chunk) : undefined;
        // Only halves shorter than the chunk. A broken cut could fill the queue forever.
        if (!halves || !halves.every((half) => lengthOf(half) < lengthOf(chunk))) continue;
        split.push(chunk);
        queue.push(...halves);
    }
    return split;
}

export function useWindowQuery<R extends IValues = IValues>({
    requestPath,
    filter,
    q,
    window,
    rangeFilter,
    sort,
    populate,
    enabled = true,
    quietStatuses,
}: IWindowQueryInput): IWindowQueryResult<R> {
    const queryClient = useQueryClient();
    const contextId = useDataContextHid();
    const path = listPathOf(requestPath);
    const active = enabled && !!path;
    const quiet = useStable(quietListOf(quietStatuses), isEqual);
    const windowTooLong = isWindowTooLong(window);

    // Build the key of every chunk once per render. The caller may give new objects on every
    // render, but equal keys keep the same queries.
    const queryKeys = new Map<string, Array<string>>();
    const queryKeyOf = (chunk: IWindowChunk): Array<string> => {
        let queryKey = queryKeys.get(chunk.key);
        if (!queryKey) {
            // Under `$and` the range never replaces a date condition of the view filter.
            const chunkFilter = mergeFilters(filter, andBranch(rangeFilter(loadRangeOf(chunk))));
            queryKey = contentListQueryKey(path, { sort, limit: WINDOW_CHUNK_LIMIT, filter: chunkFilter, populate, q });
            queryKeys.set(chunk.key, queryKey);
        }
        return queryKey;
    };
    const isOverLimit = (chunk: IWindowChunk): boolean =>
        (queryClient.getQueryData<IListResponse<R>>(queryKeyOf(chunk))?.length ?? 0) > WINDOW_CHUNK_LIMIT;
    const isAnswered = (chunk: IWindowChunk): boolean => {
        const status = queryClient.getQueryState(queryKeyOf(chunk))?.status;
        return status === "success" || status === "error";
    };
    // Without quiet statuses nothing is quiet, so the cache is not read at all.
    const isQuietFailure = (chunk: IWindowChunk): boolean => !!quiet && holdsQuietAnswer(queryClient.getQueryState(queryKeyOf(chunk)), quiet);

    const months = path ? monthChunksOf(window) : [];
    const neighbours = neighbourChunksOf(months);
    const splitChunks = splitChunksOf([...months, ...neighbours], isOverLimit);
    const splitKeys = new Set(splitChunks.map((chunk) => chunk.key));
    const touchedChunks = leafChunksOf(months, splitKeys);
    const neighbourChunks = leafChunksOf(neighbours, splitKeys);
    const touchedQuiet = touchedChunks.map(isQuietFailure);
    // The neighbours wait until every chunk of the window has its answer. After a quiet answer they
    // would only get the same answer, so they do not load at all.
    const neighboursMayLoad = touchedChunks.every(isAnswered) && !touchedQuiet.includes(true);
    const requests = useStable<Array<IChunkRequest>>([
        ...touchedChunks.map((chunk, index) => ({
            chunk, queryKey: queryKeyOf(chunk), touched: true, enabled: active, quietAnswer: touchedQuiet[index],
        })),
        ...neighbourChunks.map((chunk) => ({
            chunk, queryKey: queryKeyOf(chunk), touched: false, enabled: active && neighboursMayLoad, quietAnswer: false,
        })),
        // A split chunk does not load again. Its observer only keeps its answer in the cache. Without
        // it the cache drops the answer after cacheTime, and the hook goes back to the whole month.
        ...splitChunks.map((chunk) => ({ chunk, queryKey: queryKeyOf(chunk), touched: false, enabled: false, quietAnswer: false })),
    ], isEqual);

    const queries = useMemo(
        () => requests.map((request) => listQueryOptions<R>(request.queryKey, request.enabled, contextId, quiet, request.quietAnswer)),
        [requests, contextId, quiet],
    );
    const results = useQueries({ queries });

    const touchedResults = results.filter((_result, index) => requests[index]?.touched);
    const lists = useStable(touchedResults.map((result) => result.data?.data), sameItems);
    const records = useMemo(() => mergeChunkRecords(lists), [lists]);
    const { error, quietAnswer } = useListError(touchedResults, quiet, path);
    const isLoading = active && !quietAnswer && touchedResults.some((result) => result.status === "loading");
    const overflow = useStable(requests.filter((request, index) =>
        request.touched
        && !halveChunk(request.chunk)
        && (results[index]?.data?.length ?? 0) > WINDOW_CHUNK_LIMIT
        && overlaps(request.chunk, window),
    ).map((request) => request.chunk), isEqual);

    // The refetch reads the chunks of the last render, so the callback can stay the same.
    const loadedKeys = useRef<Array<Array<string>>>([]);
    useEffect(() => {
        loadedKeys.current = requests.filter((request) => request.enabled).map((request) => request.queryKey);
    }, [requests]);
    const refetch = useCallback(async () => {
        await Promise.all(loadedKeys.current.map((queryKey) => queryClient.refetchQueries({ queryKey, exact: true })));
    }, [queryClient]);

    return useMemo(
        () => ({ records, isLoading, overflow, error, windowTooLong, refetch }),
        [records, isLoading, overflow, error, windowTooLong, refetch],
    );
}
