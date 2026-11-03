import type { QueryKey, QueryObserverResult, RefetchOptions, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { ErrorResponse } from "./queryErrorNotification";
import type { IQuery, IValues } from "herp-types";
import { CONTENT_TYPE_SEPARATOR, parseContentType, typeOfHidOrType } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { useDataContextHid } from "../app/dataContext/DataContext";
import getFetchPathById from "./getFetchPathById";
import { retryUnlessQuiet } from "./quietStatuses";

/**
 * @file `useContentById`: fetches one record (or configuration) by its hid through the endpoint its
 * type names. A caller's `meta` (e.g. quiet statuses, see `quietStatuses.ts`) adds to the context
 * header instead of replacing it; a missing record and an answer the caller declared quiet are not
 * retried.
 */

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
    const type = contentId ? typeOfHidOrType(contentId) : undefined;
    const contentRef = type ? parseContentType(type) : undefined;

    if (contentRef) {
        queryString.push(`/content/${contentRef.bundle}/${contentRef.entity}/${contentId}`);
        if (query && query.populateLevel) queryString.push("populateLevel=" + JSON.stringify(query.populateLevel));
        if (query && query.populate) {
            query.populate.forEach(p => {
                queryString.push("populate=" + p);
            })
        } 
    }

    if (type && !type.includes(CONTENT_TYPE_SEPARATOR)) {
        queryString.push(`${getFetchPathById(type)}/${contentId}`);
    }

    const queryState= useQuery<R, ErrorResponse>(queryString, {
        enabled: !!contentId,
        cacheTime: 1000 * 60 * 60,
        staleTime: 500,
        // A missing record stays missing — retrying a 404 only multiplies the requests. An answer the
        // caller declared quiet (its `meta.quietStatuses`) would come back the same, too.
        retry: (failureCount, error) => !isNotFoundError(error) && retryUnlessQuiet(failureCount, error),
        ...options,
        // The caller's meta (quiet statuses, see QUIET_FORBIDDEN) adds to the context header.
        meta: {
            ...options?.meta,
            headers: {
                "HerpContextId": contextId,
            },
        },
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