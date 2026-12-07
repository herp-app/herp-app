import { useRef } from "react";
import { sameItems, useStable } from "./useWindowQuery";

/**
 * @file Keeps the last records while new keys load. A new filter, q or window gives new query keys
 * in useWindowQuery and usePagedListQuery. Then their records are empty and isLoading is true until
 * the answers come, and a planner or calendar would blink. This hook gives the last records that
 * were not loading while isLoading is true, also when some chunks already answered. The new answer
 * replaces them. A new reset key (the request path) drops the hold, so the records of another
 * entity never show. A caller that is stalled passes an empty list with isLoading false, so the
 * hold ends. The result keeps its identity while the items stay the same.
 */

interface IHold<R> {
    resetKey?: string;
    records: Array<R>;
}

/** Gives the last records that were not loading while `isLoading` is true. A new `resetKey` drops them. */
export function useHeldRecords<R>(records: Array<R>, isLoading: boolean, resetKey?: string): Array<R> {
    // Like useStable, the ref is written during render. The value only depends on the inputs.
    const held = useRef<IHold<R> | undefined>(undefined);
    if (!isLoading) held.current = { resetKey, records };
    else if (held.current && held.current.resetKey !== resetKey) held.current = undefined;
    // While not loading, the hold is the records of this render.
    return useStable(held.current?.records ?? records, sameItems);
}
