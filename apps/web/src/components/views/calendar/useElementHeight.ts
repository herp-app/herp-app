import type { RefObject } from "react";
import { useLayoutEffect, useState } from "react";

/**
 * @file The height of an element in pixels, kept up to date with a ResizeObserver. The calendar
 * sizes its hours by it. Without a ResizeObserver (jsdom) the height is read once.
 */

export function useElementHeight(ref: RefObject<HTMLElement>): number {
    const [height, setHeight] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        setHeight(element.clientHeight);
        if (typeof ResizeObserver === "undefined") return undefined;
        const observer = new ResizeObserver(() => setHeight(element.clientHeight));
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return height;
}
