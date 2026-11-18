import type { FieldDesignMode, ILayoutElement, ILayoutSlotData, LabelPlacement, LayoutGapSize } from 'herp-types';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { Box, Typography } from '@mui/material';
import LayoutRegion from './LayoutRegion';
import LayoutTabs from './LayoutTabs';
import LayoutFieldset from './LayoutFieldset';
import LayoutWrapper from './LayoutWrapper';
import LayoutFixToTop from './LayoutFixToTop';
import { getGap } from './LayoutUtils';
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
 * proposes its field design and label placement to the fields inside it; the module box and the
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

/** Slot gap classes, mirroring `GAP_MAP` (unset → `sm`, like `getGap`). */
const GAP_CLASS: Record<LayoutGapSize, string> = {
    none: styles.gapNone,
    xs: styles.gapXs,
    sm: styles.gapSm,
    md: styles.gapMd,
    lg: styles.gapLg,
    xl: styles.gapXl,
};

function slotClassName(base: string, gap: LayoutGapSize | undefined): string {
    return [base, (gap && GAP_CLASS[gap]) || styles.gapSm].join(' ');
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

/** The presentation a slot proposes to the fields inside it: only the axes it sets, and an
 *  `inline` row proposes labels on top unless the slot sets a label placement itself. Shared with
 *  the designer canvas. */
export function slotPresentationProposal(
    data: Pick<ILayoutSlotData, 'layout' | 'fieldDesign' | 'labelPlacement'>,
): { fieldDesign?: FieldDesignMode; labelPlacement?: LabelPlacement } | undefined {
    const labelPlacement = data.labelPlacement ?? (data.layout === 'inline' ? 'top' : undefined);
    if (!data.fieldDesign && !labelPlacement) return undefined;
    return { fieldDesign: data.fieldDesign, labelPlacement };
}

/** The box of a slot. The legacy branches (grid by columns, aligned stack, plain stack) are kept
 *  as they were; `inline` and the auto-fit grid of `minColumnWidth` are CSS Modules. Every branch
 *  carries `data-slot`, so a container (a `strip` wrapper) can address the slot's items. */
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
        return <Box data-slot="" sx={{
            display: 'grid',
            gridTemplateColumns: data.columns.map((c) => `${c.span}fr`).join(' '),
            gap: getGap(data.gap),
            ...(align ? { justifyItems: align === 'center' ? 'center' : align === 'right' ? 'end' : 'start' } : {}),
        }}>{children}</Box>;
    }
    // Horizontal alignment: a flex column shrinks children to content
    // width and aligns them on the cross axis. Only applied when set, so
    // the default keeps full-width stacked children.
    if (align) {
        return <Box data-slot="" sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start',
        }}>{children}</Box>;
    }
    return <div data-slot="">{children}</div>;
}

/** A slot: its box, plus its presentation proposal for the fields inside (only the axes it sets;
 *  an `inline` row proposes labels on top unless the slot sets a label placement itself). */
export function LayoutSlotBox({ data, children }: { data: ILayoutSlotData; children: ReactNode }): ReactElement {
    const box = <LayoutSlotContainer data={data}>{children}</LayoutSlotContainer>;
    const proposal = slotPresentationProposal(data);
    if (!proposal) {
        return box;
    }
    return (
        <FieldPresentationProvider fieldDesign={proposal.fieldDesign} labelPlacement={proposal.labelPlacement}>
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
