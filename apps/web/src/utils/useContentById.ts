import type { QueryKey, QueryObserverResult, RefetchOptions, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { ErrorResponse } from "./queryErrorNotification";
import type { IQuery, IValues } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useDataContextHid } from "../app/dataContext/DataContext";
import getFetchPathById from "./getFetchPathById";

/**
 * True when a by-id request answered 404: the record no longer exists (a
 * dangling reference to a deleted record). Callers embed a hint where the
 * reference is shown instead of raising a global error (see the axios
 * interceptor, which skips 404s for that reason).
 */
export function isNotFoundError(error?: ErrorResponse | null): boolean {
    return error?.response?.status === 404;
}

/**
 * Fetches a list of content
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} contentId The id of the content. E.q.: Content__system__users.627cd741d0872e395735d841 or just Content_system_roles
 */
export default function useContentById<R extends IValues = IValues>(contentId?: string, query?: Pick<IQuery, "populateLevel" | "populate">, options?: Omit<UseQueryOptions<R, ErrorResponse, R, QueryKey>, "queryKey">): UseQueryResult<R, ErrorResponse> {
    const contextId = useDataContextHid();
    let queryString: Array<string> = [];
    const [contentType] = contentId ? contentId?.split(".") : [undefined, undefined];
    const referenceType = contentType ? contentType.split("__") : undefined;
    
    if (referenceType && referenceType[0] === "Content" && referenceType.length === 3) {  
        queryString.push(`/content/${referenceType[1]}/${referenceType[2]}/${contentId}`);
        if (query && query.populateLevel) queryString.push("populateLevel=" + JSON.stringify(query.populateLevel));
        if (query && query.populate) {
            query.populate.forEach(p => {
                queryString.push("populate=" + p);
            })
        } 
    }

    if (referenceType?.length === 1) {
        queryString.push(`${getFetchPathById(referenceType[0])}/${contentId}`);
    }

    const queryState= useQuery<R, ErrorResponse>(queryString, {
        enabled: !!contentId,
        cacheTime: 1000 * 60 * 60,
        staleTime: 500,
        // A missing record stays missing — retrying a 404 only multiplies the requests.
        retry: (failureCount, error) => !isNotFoundError(error) && failureCount < 3,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
        },
        ...options,
    });

    // Stable identity: callers put it into effect deps (e.g. a "reload when the
    // value changes" effect) — a fresh function per render would re-run them on
    // every render, and on a failing request that means a refetch loop.
    const queryRefetch = queryState.refetch;
    const refetch = useCallback((options?: RefetchOptions): Promise<QueryObserverResult<R, ErrorResponse>> => {
        if (!!contentId) {
            return queryRefetch(options);
        }

        return new Promise(() => {

        });
    }, [contentId, queryRefetch]);

    return {...queryState, refetch};
}