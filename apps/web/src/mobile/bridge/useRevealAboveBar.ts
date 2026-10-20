import { useEffect } from "react";
import { isTypingTarget, revealScrollDelta } from "./barCoverage";

/**
 * @file `useRevealAboveBar`: keeps the field being typed into above the shell's task bar. The
 * keyboard's own reveal scrolls a focused field to just above the keyboard — where the bar rides —
 * so after focus, input and every visual-viewport resize (keyboard in or out) the page scrolls the
 * focused field up by what the bar still covers. The inset also becomes the root's
 * `scroll-padding-bottom`, so `scrollIntoView` reveals (e.g. of an invalid field) clear the bar.
 */

/** Keeps the focused typing target above the bottom `bottomInset` CSS px of the visible viewport. */
export default function useRevealAboveBar(bottomInset: number): void {
    useEffect(() => {
        if (bottomInset <= 0) return undefined;
        const root = document.documentElement;
        const previous = root.style.scrollPaddingBottom;
        root.style.scrollPaddingBottom = `${bottomInset}px`;
        return () => {
            root.style.scrollPaddingBottom = previous;
        };
    }, [bottomInset]);

    useEffect(() => {
        if (bottomInset <= 0) return undefined;
        let frame: number | undefined;

        const reveal = () => {
            frame = undefined;
            const active = document.activeElement;
            if (!isTypingTarget(active)) return;
            const rect = active.getBoundingClientRect();
            const viewport = window.visualViewport;
            const delta = revealScrollDelta({
                elementTop: rect.top,
                elementBottom: rect.bottom,
                visibleTop: viewport?.offsetTop ?? 0,
                visibleHeight: viewport?.height ?? window.innerHeight,
                bottomInset,
            });
            if (delta > 0) window.scrollBy({ top: delta });
        };
        // After the browser's own reveal and layout of this frame.
        const schedule = () => {
            if (frame === undefined) frame = requestAnimationFrame(reveal);
        };

        const viewport = window.visualViewport;
        document.addEventListener("focusin", schedule);
        document.addEventListener("input", schedule);
        viewport?.addEventListener("resize", schedule);
        // The inset changed (the bar appeared or moved onto the keyboard): check the focused field now.
        schedule();
        return () => {
            document.removeEventListener("focusin", schedule);
            document.removeEventListener("input", schedule);
            viewport?.removeEventListener("resize", schedule);
            if (frame !== undefined) cancelAnimationFrame(frame);
        };
    }, [bottomInset]);
}
