import type { QueryKey, UseQueryOptions, UseQueryResult } from '@tanstack/react-query'
import type { IListResponse, IQuery, IValues } from "herp-types";
import type { ErrorResponse } from "./queryErrorNotification";
import { useQuery } from '@tanstack/react-query'
import { useDataContextHid } from "../app/dataContext/DataContext";

/**
 * Fetches a list of content
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} path The path of the endpoint to call. should start with a /
 */
export default function useContent<R extends IValues = IValues>(path?: string, query?: IQuery, options?: Omit<UseQueryOptions<IListResponse<R>, ErrorResponse, IListResponse<R>, QueryKey>, "queryKey">): UseQueryResult<IListResponse<R>, ErrorResponse> {
    const contextId = useDataContextHid();
    let queryString: Array<string> = [];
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

    const queryState = useQuery<IListResponse<R>, ErrorResponse>(queryString, {
        enabled: !!path,
        cacheTime: 1000 * 60 * 60,
        staleTime: 1000,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
        },
        ...options,
    });

    return queryState;
}