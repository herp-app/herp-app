/**
 * @file Pure helpers for what the shell's native task bar covers in the page: the part of the
 * shell's inset the visible viewport does not already leave out, the scroll that
 * reveals a focused field above the bar (the keyboard's own reveal stops right above the keyboard,
 * where the bar sits), which elements count as being typed into, and whether a portalled page
 * overlay (dialog, popover, menu, autocomplete list) is open — the bar must neither hide nor act
 * behind it.
 */

/**
 * Open MUI overlays portalled into `<body>`: every Modal (Dialog — herp's ModalRoot and record
 * modals among them — Popover, Menu, Select list, Drawer) and every Popper except tooltips
 * (Autocomplete list, pickers). A kept-mounted closed Modal carries `MuiModal-hidden`.
 */
export const PAGE_OVERLAY_SELECTOR = ".MuiModal-root:not(.MuiModal-hidden), .MuiPopper-root:not(.MuiTooltip-popper)";

/**
 * What the shell's report covers of the visible page: `bottomInset` is measured from the WebView's
 * bottom edge (keyboard under the bar included); the part of it the visual viewport already leaves
 * out (`layoutHeight - visibleHeight`, a keyboard the WebView knows about) hides nothing more.
 * Covers both a WebView that shrinks its visual viewport for the keyboard (iOS, Android with IME
 * insets) and one that does not.
 */
export function coveredInset(bottomInset: number, layoutHeight: number, visibleHeight: number): number {
    if (!Number.isFinite(bottomInset) || bottomInset <= 0) return 0;
    const leftOut = Number.isFinite(layoutHeight) && Number.isFinite(visibleHeight) ? Math.max(0, layoutHeight - visibleHeight) : 0;
    return Math.max(0, Math.ceil(bottomInset - leftOut));
}

/** Space kept between a revealed field and the bar, in CSS px. */
export const REVEAL_MARGIN = 12;

/** True while a portalled overlay is open among `root`'s direct children (where MUI portals land). */
export function hasOpenOverlay(root: ParentNode): boolean {
    for (const child of Array.from(root.children)) {
        if (child.matches(PAGE_OVERLAY_SELECTOR)) return true;
    }
    return false;
}

/** Input types that open no keyboard: nothing to reveal for them. */
const NON_TEXT_INPUTS = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** True for an element the user types into (text input, textarea, contenteditable). */
export function isTypingTarget(element: Element | null): element is HTMLElement {
    if (!element || !(element instanceof HTMLElement)) return false;
    if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
    if (element instanceof HTMLInputElement) return !NON_TEXT_INPUTS.has(element.type) && !element.readOnly && !element.disabled;
    return element.isContentEditable === true;
}

export type RevealGeometry = {
    /** The element's box in layout-viewport coordinates (`getBoundingClientRect`). */
    elementTop: number;
    elementBottom: number;
    /** The visible part of the layout viewport (`visualViewport.offsetTop` / `.height`). */
    visibleTop: number;
    visibleHeight: number;
    /** CSS px the shell's bar covers at the bottom of the visible part. */
    bottomInset: number;
    margin?: number;
};

/**
 * How far to scroll down (CSS px, 0 = nothing) so the element's bottom ends `margin` above the
 * bar. Never scrolls its top out of view: an element taller than the free band keeps its top
 * visible.
 */
export function revealScrollDelta({ elementTop, elementBottom, visibleTop, visibleHeight, bottomInset, margin = REVEAL_MARGIN }: RevealGeometry): number {
    const values = [elementTop, elementBottom, visibleTop, visibleHeight, bottomInset, margin];
    if (!values.every(Number.isFinite) || bottomInset <= 0) return 0;
    const freeBottom = visibleTop + visibleHeight - Math.max(0, bottomInset) - margin;
    const needed = elementBottom - freeBottom;
    if (needed <= 0) return 0;
    const topRoom = elementTop - (visibleTop + margin);
    return Math.max(0, Math.ceil(Math.min(needed, topRoom)));
}
