import { useEffect, useState } from "react";

/**
 * Returns a debounced copy of `value` that only updates after `delay`
 * milliseconds have passed without a further change. Useful to throttle
 * server round-trips driven by fast-changing input (e.g. search-as-you-type).
 */
export default function useDebouncedValue<T>(value: T, delay: number = 300): T {
    const [debounced, setDebounced] = useState<T>(value);

    useEffect(() => {
        const handle = setTimeout(() => setDebounced(value), delay);
        return () => clearTimeout(handle);
    }, [value, delay]);

    return debounced;
}
