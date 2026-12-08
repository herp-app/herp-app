import type { ILayoutRegion, LayoutGapSize, LayoutGridSpan } from 'herp-types';
import { layoutTreeSlotIds } from 'herp-types/utils';
import gapStyles from './LayoutGap.module.css';

/**
 * @file Small helpers of the layout renderer: the gap of a region or slot as a CSS Module class
 * (`gapClassOf`) and as MUI spacing units for the designer canvas (`getGap`), the grid columns
 * of a region, and the empty-card rule (`isRegionWithoutPlacements`).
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

/**
 * The empty-card rule: a region shows nothing when it holds at least one slot (nested containers
 * included) and none of its slots has a placement (`placedSlots`: the slots of the layout's slot
 * list and of code overrides). A card around such a region is left out, on forms and displays
 * alike; a feature that is switched off leaves its cards this way. A placement hidden by its
 * condition still counts, so such a card stays. A region without any slot is never judged empty.
 */
export function isRegionWithoutPlacements(region: ILayoutRegion | undefined | null, placedSlots: { has(slotId: string): boolean }): boolean {
    const slotIds = layoutTreeSlotIds(region);
    return slotIds.length > 0 && !slotIds.some((slotId) => placedSlots.has(slotId));
}
