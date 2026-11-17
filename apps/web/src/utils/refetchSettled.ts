import type { QueryObserverResult, RefetchOptions } from "@tanstack/react-query";

/**
 * @file `refetchSettled`: refetches a query and gives back a result whose fetch really finished.
 * A plain refetch() can come back too early. When another refetch of the same query starts while
 * it is in flight (for example the live refresh of a `content:update` event), react-query cancels
 * the first fetch. Its caller then gets the current result, which still has the old data and
 * `isFetching: true`. A form that seeds from it shows the values from before the save.
 */

/** How often the helper joins a newer fetch at most, so it can never loop forever. */
export const MAX_JOINS = 3;

/**
 * Starts a fresh fetch with `refetch()` and waits until a fetch really finished. When the result
 * says it is still fetching, its own fetch was cancelled by a newer one. Then it joins that newer
 * fetch with `cancelRefetch: false` instead of cancelling it. The newer fetch started after ours,
 * so it brings data that is at least as new. After MAX_JOINS joins it gives back the last result.
 */
export async function refetchSettled<TData, TError>(
    refetch: (options?: RefetchOptions) => Promise<QueryObserverResult<TData, TError>>,
): Promise<QueryObserverResult<TData, TError>> {
    let result = await refetch();
    for (let joins = 0; result.isFetching && joins < MAX_JOINS; joins++) {
        result = await refetch({ cancelRefetch: false });
    }
    return result;
}
