import { spacing } from "../theme/theme";

/**
 * @file Geometry of the floating Liquid Glass bottom bar (iOS 26+): the three bubbles float over the
 * home content together with the status strip above it (the floating dock), so the scroll content
 * needs a bottom padding of the whole dock to keep the last card and the Open tasks section
 * reachable above both. The solid bar of the other platforms stays in the
 * layout and needs none of this. Pure module, no React Native import.
 */

/** Height of the glass bubbles (profile, scan, tenant): a 44 pt touch row plus padding; half of it rounds them. */
export const CAPSULE_HEIGHT = 52;
/** Transparent space above the bubbles inside the floating bar. */
export const FLOATING_BAR_TOP_GAP = spacing.sm;
/** Space between the bubbles' top edge and the end of the scrolled-up content. */
export const FLOATING_CONTENT_GAP = spacing.md;

/**
 * Space below the bubbles: it sits a little into the home-indicator area like the system tab bar,
 * but never closer than `spacing.sm` to the screen edge (devices without a bottom inset).
 */
export function floatingBarBottomGap(bottomInset: number): number {
    return Math.max(bottomInset - spacing.xs, spacing.sm);
}

/** The floating bar's full height (top gap, bubbles, bottom gap) before it has been measured. */
export function estimatedFloatingBarHeight(bottomInset: number): number {
    return FLOATING_BAR_TOP_GAP + CAPSULE_HEIGHT + floatingBarBottomGap(bottomInset);
}

/**
 * Bottom padding of the home scroll content under the floating dock: its measured height (the bar
 * grows with larger text, a shown status strip adds its own) or the bar estimate until the first
 * layout, plus a small gap.
 */
export function floatingContentPadding(measuredDockHeight: number | undefined, bottomInset: number): number {
    const dock = measuredDockHeight !== undefined && measuredDockHeight > 0 ? measuredDockHeight : estimatedFloatingBarHeight(bottomInset);
    return Math.ceil(dock) + FLOATING_CONTENT_GAP;
}
