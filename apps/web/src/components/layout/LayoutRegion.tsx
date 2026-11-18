import type { ILayoutRegion } from 'herp-types';
import type { CSSProperties } from 'react';
import LayoutElement from './LayoutElement';
import { gapClassOf, gridTemplateColumnsOf } from './LayoutUtils';
import HtmlComment from '../../utils/HtmlComment';
import styles from './LayoutRegion.module.css';

/**
 * @file Renders a layout region: its elements as a grid by columns or as a stack, in a plain div
 * styled by a CSS Module (no MUI box, so a region costs no style work on a render). A grid column
 * never grows past its share, so long content scrolls or wraps inside it. The layout's root region
 * tells its elements they sit at the root level, where page areas may leave the tree for their
 * page-host targets.
 */

type Props = {
    region: ILayoutRegion;
    slotMap: Map<string, React.ReactNode>;
    /** This is the layout's root region (only `Layout` sets it). */
    root?: boolean;
};

export default function LayoutRegion({ region, slotMap, root }: Props) {
    const gapClass = gapClassOf(region.gap);
    const isGrid = region.layout === 'grid';

    if (isGrid && region.columns) {
        return (
            <div className={`${styles.grid} ${gapClass}`} data-region-layout="grid" style={{ '--region-columns': gridTemplateColumnsOf(region.columns) } as CSSProperties}>
                <HtmlComment text={`REGION: grid ${region.columns.length} col(s)`} />
                {(region.elements ?? []).map((element, idx) => (
                    <LayoutElement key={idx} element={element} slotMap={slotMap} atRoot={root} />
                ))}
            </div>
        );
    }

    return (
        <div className={`${styles.stack} ${gapClass}`} data-region-layout="stack">
            <HtmlComment text={`REGION: ${region.layout ?? 'flex'}`} />
            {(region.elements ?? []).map((element, idx) => (
                <LayoutElement key={idx} element={element} slotMap={slotMap} atRoot={root} />
            ))}
        </div>
    );
}
