import { useMemo } from "react";
import { useQuery, type QueryKey, type UseQueryResult } from "@tanstack/react-query";
import { createAppApi } from "./appClient.js";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type AppQueryOptions<TData> = {
    appName: string;
    path: string;
    method?: HttpMethod;
    params?: Record<string, unknown>;
    data?: unknown;
    queryKey?: QueryKey;
    enabled?: boolean;
    staleTime?: number;
    /** A transform applied to the response before it is handed out. */
    select?: (data: TData) => TData;
};

/** `createAppApi` memoised per app name. */
export function useAppApi(appName: string) {
    return useMemo(() => createAppApi(appName), [appName]);
}

/**
 * A react-query request against the widget's app, keyed by app, method, path, params and body.
 * Runs on the query client of whatever tree the widget renders in (the host's, or the app page's).
 */
export function useAppQuery<TData = unknown>({
    appName,
    path,
    method = "GET",
    params,
    data,
    queryKey,
    enabled = true,
    staleTime = 0,
    select,
}: AppQueryOptions<TData>): UseQueryResult<TData, unknown> {
    const api = useAppApi(appName);

    return useQuery<TData, unknown>({
        queryKey: queryKey ?? ["app", appName, method, path, params, data],
        enabled,
        staleTime,
        select,
        queryFn: async () => {
            const res = await api.request<TData>({
                url: path,
                method,
                params,
                data,
            });
            return res.data;
        },
    });
}
