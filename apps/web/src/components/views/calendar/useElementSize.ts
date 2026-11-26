import type { RefObject } from "react";
import { useLayoutEffect, useState } from "react";

/**
 * @file The width and the height of an element in pixels, kept up to date with a ResizeObserver.
 * The calendar sizes its hours and its month rows by them and opens in the agenda when it is
 * narrow. Without a ResizeObserver (jsdom) the size is read once. 0 means "not known yet".
 */

export interface IElementSize {
    width: number;
    height: number;
}

const NO_SIZE: IElementSize = { width: 0, height: 0 };

export function useElementSize(ref: RefObject<HTMLElement>): IElementSize {
    const [size, setSize] = useState<IElementSize>(NO_SIZE);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        const read = () => setSize((previous) => (
            previous.width === element.clientWidth && previous.height === element.clientHeight
                ? previous
                : { width: element.clientWidth, height: element.clientHeight }
        ));
        read();
        if (typeof ResizeObserver === "undefined") return undefined;
        const observer = new ResizeObserver(read);
        observer.observe(element);
        return () => observer.disconnect();
    }, [ref]);
    return size;
}
