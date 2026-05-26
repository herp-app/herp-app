import type { LayoutGapSize } from 'herp-types';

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
