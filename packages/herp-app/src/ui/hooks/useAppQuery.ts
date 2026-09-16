import { useAppQuery as useAppQueryBase, type AppQueryOptions } from "herp-widget/runtime";
import { useHerpHydrated } from "../reactQuery/HerpHydration.js";

export type { AppQueryOptions };

/**
 * `herp-widget/runtime`'s `useAppQuery` for an app page rendered with SSR: the request waits until
 * the page is hydrated on the client, because the server has neither the cookie nor a browser.
 */
export function useAppQuery<TData = unknown>(options: AppQueryOptions<TData>) {
    //@ts-ignore — import.meta.env is provided by Vite in the client build
    const isServer = !!import.meta.env.SSR;
    const hydrated = useHerpHydrated();

    return useAppQueryBase<TData>({
        ...options,
        enabled: (options.enabled ?? true) && !isServer && hydrated,
    });
}
