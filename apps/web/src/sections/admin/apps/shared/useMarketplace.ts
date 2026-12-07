import type { IMarketplaceList } from "herp-types";
import { useQuery } from "@tanstack/react-query";
import { APP_MARKETPLACE_QUERY_KEY } from "./appQueries";

/**
 * @file The marketplace as the core answers it: the apps herp.app offers, each marked when it was
 * added or installed, and whether this herp can install apps (it needs a container runtime). The
 * marketplace page, the recommendations above the app list and the dashboard tips read it.
 */

/** How long the catalog counts as fresh in the browser; the core keeps its own copy longer. */
const MARKETPLACE_STALE_TIME = 5 * 60 * 1000;

export function useMarketplace() {
    return useQuery<IMarketplaceList>(APP_MARKETPLACE_QUERY_KEY, {
        retry: false,
        refetchOnWindowFocus: false,
        staleTime: MARKETPLACE_STALE_TIME,
    });
}
