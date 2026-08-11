import { useMemo } from "react";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { createAppApi } from "../api/appClient.js";
import { useHerpHydrated } from "../reactQuery/HerpHydration.js";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type AppQueryOptions<TData> = {
  appName: string;
  path: string;
  method?: HttpMethod;
  params?: any;
  data?: any;
  queryKey?: QueryKey;
  enabled?: boolean;
  staleTime?: number;
};


export function useAppQuery<TData = unknown>({
  appName,
  path,
  method = "GET",
  params,
  data,
  queryKey,
  enabled = true,
  staleTime = 0,
}: AppQueryOptions<TData>) {
  const api = useMemo(() => createAppApi(appName), [appName]);

  //@ts-ignore
  const isServer = !!import.meta.env.SSR;
  const hydrated = useHerpHydrated();

  const finalEnabled = enabled && !isServer && hydrated;

  return useQuery<TData>({
    queryKey: queryKey ?? ["app", appName, method, path, params, data],
    enabled: finalEnabled,
    staleTime,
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
