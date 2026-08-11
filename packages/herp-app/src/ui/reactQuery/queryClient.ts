import { QueryClient } from "@tanstack/react-query";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });
}

// Client-Singleton (nur im Browser!)
let browserQueryClient: QueryClient | null = null;

export function getQueryClient(): QueryClient {
  //@ts-ignore
  const isServer = !!import.meta.env.SSR;
  if (isServer) return createQueryClient();

  if (!browserQueryClient) browserQueryClient = createQueryClient();
  return browserQueryClient;
}
