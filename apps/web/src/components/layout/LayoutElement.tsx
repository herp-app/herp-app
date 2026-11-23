import type { ILayoutElement, ILayoutSlotData, LabelPlacement, LayoutGapSize } from 'herp-types';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Typography } from '@mui/material';
import { FieldRowList } from 'herp-ui';
import LayoutRegion from './LayoutRegion';
import LayoutTabs from './LayoutTabs';
import LayoutFieldset from './LayoutFieldset';
import LayoutWrapper from './LayoutWrapper';
import LayoutFixToTop from './LayoutFixToTop';
import { gapClassOf } from './LayoutUtils';
import LayoutCollapse from './LayoutCollapse';
import LayoutPageArea from './LayoutPageArea';
import { useLayoutVisibilityContext } from './LayoutVisibility';
import { useLayoutSlotState } from './LayoutSlotState';
import { FieldPresentationProvider } from '../fields/fieldPresentation';
import styles from './LayoutElement.module.css';

/**
 * @file Renders one structural layout element (slot, heading, region, tabs, collapse, fieldset,
 * wrapper, fixToTop, pageArea) under the layout's visibility rules. A page area is offered its
 * page-host target only at the layout's root level (`atRoot`). A slot renders its mapped content
 * in its box (stack, grid by columns, auto-fit grid by `minColumnWidth`, wrapping `inline` row) and
 * proposes its label placement to the fields inside it; the module box and the
 * proposal are exported for the designer canvas. A slot whose every placement was hidden as an
 * empty field renders no box (only its empty-field reporters).
 */

type Props = {
    element: ILayoutElement;
    slotMap: Map<string, React.ReactNode>;
    /** The element sits directly in the layout's root region. */
    atRoot?: boolean;
};

function getElementEntry(element: ILayoutElement): [string, any] | null {
    const key = Object.keys(element).find(k => k !== '_hid');
    if (!key) return null;
    return [key, (element as any)[key]];
}

/** The class of a slot box with its gap (an unset gap is `sm`). */
function slotClassName(base: string, gap: LayoutGapSize | undefined): string {
    return `${base} ${gapClassOf(gap)}`;
}

/** The CSS-Module box of a slot (`inline` row, auto-fit grid of `minColumnWidth`). */
export interface SlotModuleBox {
    layout: 'inline' | 'autoGrid';
    className: string;
    style?: CSSProperties;
}

/** The CSS-Module box of a slot, or undefined for the legacy boxes (grid by columns, aligned
 *  stack, plain stack). Shared with the designer canvas, so both draw the same box. */
export function slotModuleBox(data: Pick<ILayoutSlotData, 'layout' | 'minColumnWidth' | 'gap'>): SlotModuleBox | undefined {
    if (data.layout === 'inline') {
        return { layout: 'inline', className: slotClassName(styles.inline, data.gap) };
    }
    if (data.layout === 'grid' && data.minColumnWidth) {
        return {
            layout: 'autoGrid',
            className: slotClassName(styles.autoGrid, data.gap),
            style: { '--slot-min-column': `${data.minColumnWidth}px` } as CSSProperties,
        };
    }
    return undefined;
}

/** The label placement a slot proposes to the fields inside it: its own, or labels on top in an
 *  `inline` row. Undefined when it proposes nothing. Shared with the designer canvas. */
export function slotPresentationProposal(
    data: Pick<ILayoutSlotData, 'layout' | 'labelPlacement'>,
): { labelPlacement: LabelPlacement } | undefined {
    const labelPlacement = data.labelPlacement ?? (data.layout === 'inline' ? 'top' : undefined);
    return labelPlacement ? { labelPlacement } : undefined;
}

/** The box of a slot: a plain div styled by a CSS Module, never a MUI box, so a slot costs no style
 *  work on a render. The `inline` row and the auto-fit grid of `minColumnWidth` come from
 *  `slotModuleBox` (the designer canvas draws them too); the grid by columns gets its columns as
 *  `--slot-columns`, an aligned stack is a flex column, and a plain stack is a bare div. A plain
 *  stack and a grid by columns are herp-ui FieldRowLists, which draw the lines between their field
 *  rows (handover 10.1). Every branch carries `data-slot`, so a container (a `strip` wrapper) can
 *  address the slot's items. */
function LayoutSlotContainer({ data, children }: { data: ILayoutSlotData; children: ReactNode }): ReactElement {
    const align = data.align;
    const moduleBox = slotModuleBox(data);
    if (moduleBox) {
        return (
            <div className={moduleBox.className} data-slot="" data-slot-layout={moduleBox.layout} data-align={align} style={moduleBox.style}>
                {children}
            </div>
        );
    }
    if (data.layout === 'grid' && data.columns) {
        const columns = data.columns.map((c) => `${c.span}fr`).join(' ');
        return (
            <FieldRowList className={slotClassName(styles.columns, data.gap)} data-slot="" data-slot-layout="columns" data-align={align} style={{ '--slot-columns': columns } as CSSProperties}>
                {children}
            </FieldRowList>
        );
    }
    // Horizontal alignment: a flex column shrinks children to content
    // width and aligns them on the cross axis. Only applied when set, so
    // the default keeps full-width stacked children.
    if (align) {
        return <div className={styles.alignedStack} data-slot="" data-slot-layout="alignedStack" data-align={align}>{children}</div>;
    }
    return <FieldRowList data-slot="">{children}</FieldRowList>;
}

/** A slot: its box, plus its label placement proposal for the fields inside (an `inline` row
 *  proposes labels on top unless the slot sets a label placement itself). */
export function LayoutSlotBox({ data, children }: { data: ILayoutSlotData; children: ReactNode }): ReactElement {
    const box = <LayoutSlotContainer data={data}>{children}</LayoutSlotContainer>;
    const proposal = slotPresentationProposal(data);
    if (!proposal) {
        return box;
    }
    return (
        <FieldPresentationProvider labelPlacement={proposal.labelPlacement}>
            {box}
        </FieldPresentationProvider>
    );
}

export default function LayoutElement({ element, slotMap, atRoot }: Props) {
    const { isNodeVisible } = useLayoutVisibilityContext();
    const { emptiedSlots } = useLayoutSlotState();
    const entry = getElementEntry(element);
    if (!entry) return null;
    const [key, data] = entry;

    // Structural / shared visibility: hide this node (and its subtree) when a
    // visibility group lists its stable `id` and the group's filter is false.
    // Every node variant carries `data.id`, so this gates them all uniformly.
    if (!isNodeVisible(data?.id)) return null;

    switch (key) {
        case 'slot':
            // Every placement was an empty field the host hides: no box, so the slot takes no
            // space (gap) — its content is just the reporters feeding "+N empty". Slots empty for
            // any other reason keep their box.
            if (emptiedSlots.has(data.id)) return <>{slotMap.get(data.id) ?? null}</>;
            return <LayoutSlotBox data={data as ILayoutSlotData}>{slotMap.get(data.id) ?? null}</LayoutSlotBox>;
        case 'heading':
            return (
                <Typography variant={`h${Math.min(data.props.level, 6)}` as any}>
                    {data.props.text}
                </Typography>
            );
        case 'region':
            return <LayoutRegion region={data} slotMap={slotMap} />;
        case 'tabs':
            return <LayoutTabs data={data} slotMap={slotMap} />;
        case 'collapse':
            return <LayoutCollapse data={data} slotMap={slotMap} />;
        case 'fieldset':
            return <LayoutFieldset data={data} slotMap={slotMap} />;
        case 'wrapper':
            return <LayoutWrapper data={data} slotMap={slotMap} />;
        case 'fixToTop':
            return <LayoutFixToTop data={data} slotMap={slotMap} />;
        case 'pageArea':
            return <LayoutPageArea data={data} slotMap={slotMap} atRoot={atRoot} />;
        default:
            return null;
    }
}
