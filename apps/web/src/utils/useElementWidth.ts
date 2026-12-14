import { useEffect, useState } from 'react';

/**
 * @file Tracks the rendered width of an element (ResizeObserver): the tab's page row for the sidebar
 * rail and the record column, which both switch to an overlay in a narrow tab.
 */

/** The width of `element` in px; `undefined` while there is none or it has no width yet. */
export function useElementWidth(element: HTMLElement | null): number | undefined {
    const [width, setWidth] = useState<number | undefined>(undefined);
    useEffect(() => {
        if (!element) {
            setWidth(undefined);
            return undefined;
        }
        setWidth(element.getBoundingClientRect().width || undefined);
        if (typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver((entries) => {
            const next = entries[0]?.contentRect.width;
            if (next) setWidth(next);
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, [element]);
    return width;
}
