import { useEffect, useRef } from "react";

type UseEmbeddedHeightOptions = {
  /** Minimum height in pixels reported to the parent iframe (default: 0). */
  minHeight?: number;
};

/**
 * Reports the container's scroll height to the parent iframe via postMessage
 * whenever the content resizes. The parent (LayoutEmbedded) listens for
 * `{type: "changeHeight", height}` and adjusts the iframe height accordingly.
 *
 * @returns A ref to attach to the outermost container element.
 */
export function useEmbeddedHeight<T extends HTMLElement = HTMLDivElement>(
  options?: UseEmbeddedHeightOptions,
) {
  const ref = useRef<T>(null);
  const minHeight = options?.minHeight ?? 0;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      const height = Math.max(el.scrollHeight, minHeight);
      window.parent.postMessage({ type: "changeHeight", height }, "*");
    });
    observer.observe(el);

    return () => observer.disconnect();
  }, [minHeight]);

  return ref;
}
