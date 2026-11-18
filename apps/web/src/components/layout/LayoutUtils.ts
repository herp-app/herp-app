import type { LayoutGapSize, LayoutGridSpan } from 'herp-types';
import gapStyles from './LayoutGap.module.css';

/**
 * @file Small helpers of the layout renderer: the gap of a region or slot as a CSS Module class
 * (`gapClassOf`) and as MUI spacing units for the designer canvas (`getGap`), and the grid columns
 * of a region.
 */

/** Maps gap size tokens to MUI spacing units */
export const GAP_MAP: Record<LayoutGapSize, number> = {
    none: 0,
    xs: 0.5,
    sm: 1,
    md: 2,
    lg: 3,
    xl: 4,
};

export function getGap(gap?: LayoutGapSize): number {
    return gap ? GAP_MAP[gap] ?? 1 : 1;
}

/** The gap classes of LayoutGap.module.css, one per gap size. */
const GAP_CLASS: Record<LayoutGapSize, string> = {
    none: gapStyles.none,
    xs: gapStyles.xs,
    sm: gapStyles.sm,
    md: gapStyles.md,
    lg: gapStyles.lg,
    xl: gapStyles.xl,
};

/** The CSS Module class of a gap; an unset gap is `sm`, like `getGap`. */
export function gapClassOf(gap?: LayoutGapSize): string {
    return (gap && GAP_CLASS[gap]) || gapStyles.sm;
}

/**
 * The CSS grid columns of a region. Each column is `minmax(0, <span>fr)` and not only
 * `<span>fr`, because a plain `fr` column grows with its widest content (a long log line or a
 * code block) and pushes the other columns away.
 */
export function gridTemplateColumnsOf(columns: Array<{ span: LayoutGridSpan }>): string {
    return columns.map((column) => `minmax(0, ${column.span}fr)`).join(' ');
}
