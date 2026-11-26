import type { QueryObserverResult } from "@tanstack/react-query";
import type { IValues } from "herp-types";
import { QueriesObserver } from "@tanstack/react-query";
import { useStore } from "jotai";
import { useEffect } from "react";
import { queryClient } from "../../utils/queryClient";
import { useDataContextHid } from "./DataContext";
import { loadableReferences, referenceCacheAtom, referenceLoadPath, withLoadedReference } from "./referenceCache";

/**
 * @file useReferenceLoader loads the records of the hids a context path follows and keeps them
 * fresh in the reference cache (see referenceCache.ts). It watches each hid with a react-query
 * observer on the by-id path of its type (the same key as useContentById), as long as a consumer
 * follows that hid. So a designer save that invalidates the endpoint, or any other refetch, also
 * updates the cache. A record that cannot be loaded keeps its expression waiting. Nobody asks
 * again until its query is invalidated or dropped.
 */

/** Loads the records of `hids` and keeps them fresh while the calling component lives. */
export default function useReferenceLoader(hids: readonly string[] | undefined): void {
    const store = useStore();
    // The context hid of the innermost data context, sent like useContentById sends it.
    const contextHid = useDataContextHid();
    // One string, so a new but equal array does not run the effect again.
    const wanted = loadableReferences(hids).join(",");

    useEffect(() => {
        if (!wanted) return;
        const watched = wanted.split(",");
        const observer = new QueriesObserver(queryClient, watched.map((hid) => ({
            queryKey: [referenceLoadPath(hid)],
            staleTime: 500,
            retry: false,
            // A failed load is not asked again by the next consumer, only after an invalidation.
            retryOnMount: false,
            // A record the user may not read just stays unresolved, without a log entry.
            meta: { headers: { HerpContextId: contextHid }, quietStatuses: [403] },
        })));
        const publish = (results: QueryObserverResult[]) => {
            results.forEach((result, index) => {
                if (result.data === undefined) return;
                store.set(referenceCacheAtom, (cache) => withLoadedReference(cache, watched[index], result.data as IValues));
            });
        };
        const unsubscribe = observer.subscribe(publish);
        // A record react-query already holds is published at once.
        publish(observer.getCurrentResult());
        return unsubscribe;
    }, [wanted, contextHid, store]);
}
