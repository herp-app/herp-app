import type { QueryKey, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { ErrorResponse } from "./queryErrorNotification";
import { hashQueryKey, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryClient } from "../Initializer";
import { useDataContextHid } from "../app/dataContext/DataContext";
import { holdsQuietAnswer, quietStatusesOf } from "./quietStatuses";

/**
 * @file Config reads through react-query: `useConfiguration` (cached for the session, sent with the
 * data-context header; a cached quiet answer is not asked for again on mount) and
 * `prefetchConfiguration`.
 */

/**
 * Fetches configurations from the backend
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} backendPath Path of the backend endpoint. Start with a /
 */
export default function useConfiguration<R>(backendPath?: string, options?: Omit<UseQueryOptions<R, ErrorResponse, R, QueryKey>, "queryKey">): UseQueryResult<R, ErrorResponse> {
    const contextId = useDataContextHid();
    const client = useQueryClient();
    let queryKeys: Array<string> = [];
    if (!!backendPath) queryKeys.push(backendPath);
    // A failure this caller declares quiet (QUIET_FORBIDDEN) that the cache still holds is not asked
    // for again by every widget mounting on it; a refetch or reset asks again (see holdsQuietAnswer).
    // Decided per caller: one that does not name the status quiet refetches on mount as usual.
    // Looked up by the key's hash, and only for such a caller: getQueryState walks the whole cache,
    // on every render of every widget reading a config.
    const quietStatuses = quietStatusesOf(options?.meta);
    const quietAnswer = !!quietStatuses?.length && holdsQuietAnswer(
        client.getQueryCache().get((options?.queryKeyHashFn ?? hashQueryKey)(queryKeys))?.state,
        quietStatuses,
    );
    const queryState = useQuery<R, ErrorResponse>(queryKeys, {
        enabled: !!backendPath,
        cacheTime: 1000 * 60 * 60 * 5,
        staleTime: Infinity,
        ...options,
        ...(quietAnswer ? { retryOnMount: false, refetchOnMount: false } : {}),
        // The caller's meta (quiet statuses, see QUIET_FORBIDDEN) adds to the context header.
        meta: {
            ...options?.meta,
            headers: {
                "HerpContextId": contextId,
            },
        },
    });

    return queryState;
}


async function prefetchConfiguration<R>(backendPath?: string, options?: Omit<UseQueryOptions<R, Error, R, QueryKey>, "queryKey">) {
    let queryKey: Array<string> = [];
    if (!!backendPath) queryKey.push(backendPath);

    // The results of this query will be cached like a normal query
    await queryClient.prefetchQuery({
        queryKey,
        cacheTime: 1000 * 60 * 60 * 5,
        staleTime: Infinity,
        ...options,
    });
}

export {
    prefetchConfiguration,
}