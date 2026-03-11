import type { QueryKey, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";
import type { ErrorResponse } from "./queryErrorNotification";
import { useQuery} from "@tanstack/react-query";
import { queryClient } from "../Initializer";
import { useDataContext } from "../app/dataContext/DataContext";

/**
 * Fetches configurations from the backend
 *
 * @export
 * @template R Response type of the configuration
 * @param {string} backendPath Path of the backend endpoint. Start with a /
 */
export default function useConfiguration<R>(backendPath?: string, options?: Omit<UseQueryOptions<R, ErrorResponse, R, QueryKey>, "queryKey">): UseQueryResult<R, ErrorResponse> {
    const {_hid: contextId} = useDataContext();
    let queryKeys: Array<string> = [];
    if (!!backendPath) queryKeys.push(backendPath);
    const queryState = useQuery<R, ErrorResponse>(queryKeys, {
        enabled: !!backendPath,
        cacheTime: 1000 * 60 * 60 * 5,
        staleTime: Infinity,
        meta: {
            headers: {
                "HerpContextId": contextId,
            },
        },
        ...options,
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