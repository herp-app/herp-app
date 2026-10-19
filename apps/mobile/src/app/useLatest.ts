import { useLayoutEffect, useRef, type RefObject } from "react";

/**
 * @file useLatest hook: a ref kept in sync with the latest value for stable callbacks.
 */

/**
 * A ref that always holds the latest value. Lets stable callbacks (`useCallback` with no deps)
 * read current props and callbacks without re-subscribing native listeners.
 */
export function useLatest<T>(value: T): RefObject<T> {
    const ref = useRef(value);
    useLayoutEffect(() => {
        ref.current = value;
    });
    return ref;
}
