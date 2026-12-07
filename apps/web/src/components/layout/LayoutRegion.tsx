import type { ILayoutRegion } from 'herp-types';
import type { CSSProperties } from 'react';
import LayoutElement from './LayoutElement';
import { gapClassOf, gridTemplateColumnsOf } from './LayoutUtils';
import HtmlComment from '../../utils/HtmlComment';
import { useSingleColumnLayout } from './singleColumnLayout';
import styles from './LayoutRegion.module.css';

/**
 * @file Renders a layout region: its elements as a grid by columns or as a stack, in a plain div
 * styled by a CSS Module (no MUI box, so a region costs no style work on a render). A grid column
 * never grows past its share, so long content scrolls or wraps inside it. A grid of page columns
 * (regions, cards, wrappers) stacks them below 720px of its own width; a grid of slots does not. Where
 * one column is asked for (`SingleColumnLayout`) every grid is a stack. The layout's root region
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
    const singleColumn = useSingleColumnLayout();
    const isGrid = region.layout === 'grid' && !singleColumn;

    if (isGrid && region.columns) {
        // Page columns (regions, cards, wrappers side by side) stack when the grid gets narrow; a grid
        // of slots (a title beside a date) keeps its columns (designer, 2026-11-25).
        const elements = region.elements ?? [];
        const stacksNarrow = region.columns.length > 1 && elements.length > 1 && elements.every((element) => !('slot' in element));
        const grid = (
            <div
                className={`${styles.grid} ${gapClass}`}
                data-region-layout="grid"
                data-stacks-narrow={stacksNarrow ? '' : undefined}
                style={{ '--region-columns': gridTemplateColumnsOf(region.columns) } as CSSProperties}
            >
                <HtmlComment text={`REGION: grid ${region.columns.length} col(s)`} />
                {elements.map((element, idx) => (
                    <LayoutElement key={idx} element={element} slotMap={slotMap} atRoot={root} />
                ))}
            </div>
        );
        // The grid stacks by its own width: a container around it is what the query measures.
        return stacksNarrow ? <div className={styles.columnsContainer}>{grid}</div> : grid;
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
