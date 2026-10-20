/**
 * @file Pure gesture rules of the bottom sheet (`Sheet.tsx`, plan §6 "Gesture sheets"): how far the
 * sheet follows the finger on the header and on the content (where the scroll view gets the drag
 * until it sits at the top), and whether a released drag dismisses or springs back. Every helper
 * carries the `'worklet'` directive: the sheet's gesture callbacks call them on the UI thread, and
 * the tests call them as plain functions. No React Native import.
 */

/** Distance in points after which a released drag dismisses, at most. */
export const SHEET_DISMISS_DISTANCE = 120;
/** Share of the sheet height after which a released drag dismisses, when that is less. */
export const SHEET_DISMISS_FRACTION = 0.25;
/** Downward release velocity (points per ms) that dismisses regardless of the distance. */
export const SHEET_DISMISS_VELOCITY = 0.8;
/** Vertical movement before a drag is taken as one. */
export const SHEET_DRAG_SLOP = 6;
/** Horizontal movement after which a not yet started drag is left to the content. */
export const SHEET_HORIZONTAL_FAIL = 24;

export type SheetReleaseDecision = "dismiss" | "restore";

/**
 * What a released drag does: it dismisses when it went further down than
 * `min(120, 25 % of the sheet height)` or was flicked down faster than 0.8 pt/ms; otherwise the
 * sheet springs back. An upward drag never dismisses.
 */
export function sheetDismissDecision(dy: number, vy: number, height: number): SheetReleaseDecision {
    "worklet";
    if (!Number.isFinite(dy) || dy <= 0) return "restore";
    const threshold = Math.min(SHEET_DISMISS_DISTANCE, Math.max(0, height) * SHEET_DISMISS_FRACTION);
    if (dy > threshold) return "dismiss";
    if (Number.isFinite(vy) && vy > SHEET_DISMISS_VELOCITY) return "dismiss";
    return "restore";
}

/** Gesture velocities come in points per second; the dismiss rule works in points per ms. */
export function velocityPerMs(velocityPerSecond: number): number {
    "worklet";
    return Number.isFinite(velocityPerSecond) ? velocityPerSecond / 1000 : 0;
}

/** How far the sheet sits below its rest position while dragged: it follows down, never up. */
export function sheetDragOffset(dy: number): number {
    "worklet";
    return Number.isFinite(dy) && dy > 0 ? dy : 0;
}

/**
 * The anchor of a content drag that begins while the sheet is still moving (opening or springing
 * back): the finger takes the sheet where it is, so the drag is engaged from the first frame.
 * `NaN` when the sheet is at rest: the drag belongs to the scroll view until `contentDragStep`
 * engages it.
 */
export function contentDragStartAnchor(sheetOffset: number): number {
    "worklet";
    return sheetDragOffset(sheetOffset) > 0 ? -sheetDragOffset(sheetOffset) : Number.NaN;
}

export interface IContentDragInput {
    /** The finger's vertical travel since the drag began (down is positive). */
    translationY: number;
    /**
     * The travel at which the sheet sat at its rest position, `NaN` while the drag is not engaged
     * (it scrolls the content).
     */
    anchor: number;
    /** Vertical scroll offset of the sheet's content. */
    scrollY: number;
    /** The keyboard is up: someone is typing or selecting inside the sheet. */
    inputFocused: boolean;
}

export interface IContentDragStep {
    /** Where the sheet sits below its rest position. */
    offset: number;
    /** The anchor for the next step (`NaN`: not engaged). */
    anchor: number;
}

/**
 * One move of a drag on the sheet's content. The sheet follows the finger only once the drag is
 * engaged: that happens when the content is scrolled to the top and no keyboard is up — also in
 * the middle of a drag, when the content has just been scrolled back to the top — and the sheet
 * then starts from its rest position without a jump. Pulled back up past the rest position, the
 * drag disengages and the content scrolls again.
 */
export function contentDragStep({ translationY, anchor, scrollY, inputFocused }: IContentDragInput): IContentDragStep {
    "worklet";
    if (!Number.isFinite(translationY)) return { offset: 0, anchor: Number.NaN };
    let engagedAt = anchor;
    if (!Number.isFinite(engagedAt)) {
        if (inputFocused || scrollY > 0) return { offset: 0, anchor: Number.NaN };
        engagedAt = translationY;
    }
    const offset = translationY - engagedAt;
    if (offset < 0) return { offset: 0, anchor: Number.NaN };
    return { offset, anchor: engagedAt };
}
