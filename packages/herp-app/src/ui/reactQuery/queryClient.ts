import { QueryClient } from "@tanstack/react-query";

/**
 * @file Creates the react-query client. The browser shares one client, the server makes a new one per request.
 */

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

// Client singleton (browser only!)
let browserQueryClient: QueryClient | null = null;

export function getQueryClient(): QueryClient {
  //@ts-ignore
  const isServer = !!import.meta.env.SSR;
  if (isServer) return createQueryClient();

  if (!browserQueryClient) browserQueryClient = createQueryClient();
  return browserQueryClient;
}
