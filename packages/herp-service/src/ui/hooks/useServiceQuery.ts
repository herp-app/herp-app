import { useMemo } from "react";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { createServiceApi } from "../api/serviceClient.js";
import { useHerpHydrated } from "../reactQuery/HerpHydration.js";

type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ServiceQueryOptions<TData> = {
  serviceName: string;
  path: string;
  method?: HttpMethod;
  params?: any;
  data?: any;
  queryKey?: QueryKey;
  enabled?: boolean;
  staleTime?: number;
};


export function useServiceQuery<TData = unknown>({
  serviceName,
  path,
  method = "GET",
  params,
  data,
  queryKey,
  enabled = true,
  staleTime = 0,
}: ServiceQueryOptions<TData>) {
  const api = useMemo(() => createServiceApi(serviceName), [serviceName]);

  //@ts-ignore
  const isServer = !!import.meta.env.SSR;
  const hydrated = useHerpHydrated();

  const finalEnabled = enabled && !isServer && hydrated;

  return useQuery<TData>({
    queryKey: queryKey ?? ["service", serviceName, method, path, params, data],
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
