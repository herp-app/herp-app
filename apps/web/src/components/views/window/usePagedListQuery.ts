import type { UseQueryResult } from "@tanstack/react-query";
import type { IFilter, IListResponse, IListSort, IValues } from "herp-types";
import type { ErrorResponse } from "../../../utils/queryErrorNotification";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import isEqual from "lodash/isEqual";
import { useDataContextHid } from "../../../app/dataContext/DataContext";
import { contentListQueryKey } from "../../../utils/useContent";
import { holdsQuietAnswer } from "../../../utils/quietStatuses";
import { listPathOf, listQueryOptions, quietListOf, sameItems, useListError, useStable } from "./useWindowQuery";
import { WINDOW_CHUNK_LIMIT, mergeChunkRecords } from "./windowChunks";

/**
 * @file A plain list that loads page by page, with "load more". It is the backlog of the planner
 * (plan 2.2 and 4.4): the records without a date, in the order of the backlog sort, 500 per page
 * with skip. A page has at most 500 rows, the cap of the api. A new path, filter, q, sort, populate
 * or page size starts with one page again. Then records is empty and isLoading true until the first
 * page answers, the hook does not keep the old rows. A caller that should not blink keeps its last
 * records while isLoading is true. refetch loads every loaded page again, for example on a live
 * arrival. A quiet error stays while the pages load again, and a page whose quiet answer is still
 * in the cache does not ask again on mount (see useListError). Every page uses the query key, the
 * cache times and the query options of `useContent`, like the window query, so all of them share
 * the cache.
 */

/** The rows of one page. The api caps every list at this number. */
export const PAGED_LIST_PAGE_SIZE = WINDOW_CHUNK_LIMIT;

/**
 * The page size the hook uses. The api sends at most PAGED_LIST_PAGE_SIZE rows, so a bigger size
 * would move skip past rows that never came. A size below 1 or not a number gives the default.
 */
function pageSizeOf(pageSize: number | undefined): number {
    if (pageSize === undefined || !Number.isFinite(pageSize) || pageSize < 1) return PAGED_LIST_PAGE_SIZE;
    return Math.min(Math.floor(pageSize), PAGED_LIST_PAGE_SIZE);
}

export interface IPagedListQueryInput {
    /** The list endpoint, `content/<bundle name>/<entity>`. Without it nothing loads. */
    requestPath?: string;
    /** The filter of the list, already merged and resolved by the caller. */
    filter?: IFilter;
    /** The search text. */
    q?: string;
    sort?: IListSort;
    populate?: Array<string>;
    /**
     * The rows of one page. Default and most PAGED_LIST_PAGE_SIZE (500), the cap of the api. A
     * fraction is cut to whole rows, a size below 1 or not a number gives the default.
     */
    pageSize?: number;
    /** False sends no request. Default true. Records already in the cache are still returned. */
    enabled?: boolean;
    /** Statuses that are an expected answer, like 403. They are named in the meta and not retried. */
    quietStatuses?: ReadonlyArray<number>;
}

export interface IPagedListQueryResult<R extends IValues = IValues> {
    /** The records of every loaded page, every record once. */
    records: Array<R>;
    /** The number of matches. It comes from the newest answer of a page. */
    total: number;
    /**
     * True when the last page answered with success and the loaded pages do not cover the total yet.
     * A last page whose refetch failed offers no more, also when it keeps its old rows.
     */
    hasMore: boolean;
    /** Adds the next page. It does nothing while hasMore is false. */
    loadMore: () => void;
    /**
     * True until every loaded page has its first answer. A refetch of a page with rows does not
     * count. A refetch of a page that failed without rows counts again, because react-query puts
     * such a query back to loading. While the hook gives a quiet error it is false.
     */
    isLoading: boolean;
    /** Loads every loaded page again, for example on a live arrival. The callback stays the same. */
    refetch: () => Promise<void>;
    /**
     * The error of the first page that failed. A quiet 403 means the user may not read the entity. A
     * quiet error stays while the pages load again, until a page answers with rows or another error,
     * or the path changes.
     */
    error?: ErrorResponse;
}

/** What makes the list. When one of these changes, it is a new list. */
interface IListShape {
    path?: string;
    filter?: IFilter;
    q?: string;
    sort?: IListSort;
    populate?: Array<string>;
    pageSize: number;
}

type PageResult<R extends IValues> = UseQueryResult<IListResponse<R>, ErrorResponse>;

export function usePagedListQuery<R extends IValues = IValues>({
    requestPath,
    filter,
    q,
    sort,
    populate,
    pageSize,
    enabled = true,
    quietStatuses,
}: IPagedListQueryInput): IPagedListQueryResult<R> {
    const queryClient = useQueryClient();
    const contextId = useDataContextHid();
    const path = listPathOf(requestPath);
    const active = enabled && !!path;
    const quiet = useStable(quietListOf(quietStatuses), isEqual);
    // An equal input keeps the same object. A new object is a new list, and it starts with one page.
    const list = useStable<IListShape>({ path, filter, q, sort, populate, pageSize: pageSizeOf(pageSize) }, isEqual);
    const [paging, setPaging] = useState<{ list: IListShape; pages: number }>({ list, pages: 1 });
    const pages = paging.list === list ? paging.pages : 1;

    const queryKeys = useMemo(() => {
        if (!list.path) return [];
        return Array.from({ length: pages }, (_, page) => contentListQueryKey(list.path, {
            sort: list.sort,
            limit: list.pageSize,
            skip: page * list.pageSize,
            filter: list.filter,
            populate: list.populate,
            q: list.q,
        }));
    }, [list, pages]);
    // The pages whose quiet answer is still in the cache. Without quiet statuses the cache is not read.
    const quietPages = useStable(
        queryKeys.map((queryKey) => !!quiet && holdsQuietAnswer(queryClient.getQueryState(queryKey), quiet)),
        sameItems,
    );
    const queries = useMemo(
        () => queryKeys.map((queryKey, page) => listQueryOptions<R>(queryKey, active, contextId, quiet, quietPages[page])),
        [queryKeys, active, contextId, quiet, quietPages],
    );
    const results = useQueries({ queries });

    const lists = useStable(results.map((result) => result.data?.data), sameItems);
    const records = useMemo(() => mergeChunkRecords(lists), [lists]);
    // The newest answer knows the count best, for example after rows were deleted.
    const newest = results.reduce<PageResult<R> | undefined>(
        (found, result) => (result.data && (!found || result.dataUpdatedAt > found.dataUpdatedAt) ? result : found),
        undefined,
    );
    const total = newest?.data?.length ?? 0;
    const { error, quietAnswer } = useListError(results, quiet, list.path);
    const isLoading = active && !quietAnswer && results.some((result) => result.status === "loading");
    // A page still loading or a failed page offers no more. A refetch loads a failed page again.
    const hasMore = results[results.length - 1]?.status === "success" && pages * list.pageSize < total;

    // Two calls before the next render add only one page.
    const loadMore = useCallback(() => {
        if (hasMore) setPaging({ list, pages: pages + 1 });
    }, [hasMore, list, pages]);

    // The refetch reads the pages of the last render, so the callback can stay the same.
    const loadedKeys = useRef<Array<Array<string>>>([]);
    useEffect(() => {
        loadedKeys.current = active ? queryKeys : [];
    }, [active, queryKeys]);
    const refetch = useCallback(async () => {
        await Promise.all(loadedKeys.current.map((queryKey) => queryClient.refetchQueries({ queryKey, exact: true })));
    }, [queryClient]);

    return useMemo(
        () => ({ records, total, hasMore, loadMore, isLoading, refetch, error }),
        [records, total, hasMore, loadMore, isLoading, refetch, error],
    );
}
