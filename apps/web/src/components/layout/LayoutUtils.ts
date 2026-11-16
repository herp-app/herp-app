import type { LayoutGapSize, LayoutGridSpan } from 'herp-types';

/**
 * @file Small helpers of the layout renderer: the gap tokens as MUI spacing units, and the grid
 * columns of a region.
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

/**
 * The CSS grid columns of a region. Each column is `minmax(0, <span>fr)` and not only
 * `<span>fr`, because a plain `fr` column grows with its widest content (a long log line or a
 * code block) and pushes the other columns away.
 */
export function gridTemplateColumnsOf(columns: Array<{ span: LayoutGridSpan }>): string {
    return columns.map((column) => `minmax(0, ${column.span}fr)`).join(' ');
}
