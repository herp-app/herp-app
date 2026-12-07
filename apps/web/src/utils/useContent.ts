import type { QueryKey, UseQueryOptions, UseQueryResult } from '@tanstack/react-query'
import type { IListResponse, IQuery, IValues } from "herp-types";
import type { ErrorResponse } from "./queryErrorNotification";
import { useQuery } from '@tanstack/react-query'
import { useDataContextHid } from "../app/dataContext/DataContext";

/**
 * @file Loads a list of content with react-query. It also builds the query key of a list request
 * and names the cache times of a list. The window query and the paged list of planner and calendar
 * use the same key and the same times, so all of them share the cache and the default query
 * function of the app.
 */

/** How long the cache keeps a list that nobody shows. */
export const CONTENT_CACHE_TIME = 1000 * 60 * 60;

/** How long a list counts as fresh. A new mount after this time loads it again in the background. */
export const CONTENT_STALE_TIME = 1000;

/**
 * The query key of a content list request. The first item is the path, the others are the parts of
 * the query string. Empty parts are left out. Without a path the key is empty.
 */
export function contentListQueryKey(path?: string, query?: IQuery): Array<string> {
    const queryString: Array<string> = [];
    if (path) {
        queryString.push(path);
        if (query && query.sort) queryString.push("sort=" + JSON.stringify(query.sort));
        if (query && query.limit) queryString.push("limit=" + JSON.stringify(query.limit));
        if (query && query.skip) queryString.push("skip=" + JSON.stringify(query.skip));
        if (query && query.populateLevel) queryString.push("populateLevel=" + JSON.stringify(query.populateLevel));
        if (query && query.populate) query.populate.forEach(populate => queryString.push("populate=" + populate));
        if (query && query.filter) queryString.push("filter=" + JSON.stringify(query.filter));
        if (query && query.q) queryString.push("q=" + encodeURIComponent(query.q));
    }
    return queryString;
}

/**
 * Fetches a list of content
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} path The path of the endpoint to call. should start with a /
 */
export default function useContent<R extends IValues = IValues>(path?: string, query?: IQuery, options?: Omit<UseQueryOptions<IListResponse<R>, ErrorResponse, IListResponse<R>, QueryKey>, "queryKey">): UseQueryResult<IListResponse<R>, ErrorResponse> {
    const contextId = useDataContextHid();
    const queryString = contentListQueryKey(path, query);

    const queryState = useQuery<IListResponse<R>, ErrorResponse>(queryString, {
        enabled: !!path,
        cacheTime: CONTENT_CACHE_TIME,
        staleTime: CONTENT_STALE_TIME,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
        },
        ...options,
    });

    return queryState;
}
