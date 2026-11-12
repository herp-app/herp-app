import type { ILayoutWrapperData, LabelPlacement, WidgetLabelPlacement, WrapperVariant } from 'herp-types';
import type { ReactNode } from 'react';
import { Box, Card, CardContent, Paper } from '@mui/material';
import { presentation } from 'herp-context';
import LayoutRegion from './LayoutRegion';
import { useDataContextById } from '../../app/dataContext/DataContext';
import type { PresentationValues } from '../../app/dataContext/presentationContext';
import { FieldPresentationProvider } from '../fields/fieldPresentation';
import styles from './LayoutWrapper.module.css';

/**
 * @file The `wrapper` layout element: a purely visual container (card, paper, outlined, plain, or a
 * `strip` of key facts). It proposes its `labelPlacement` to the fields inside, which they inherit
 * unless a slot, placement or widget sets its own (`inherit` and unset pass the enclosing proposal
 * on). A strip presents its fields completely (Johannes, 2026-11-12): framed on the paper surface,
 * every item of its slots a cell with hairlines between the cells (no box around the values),
 * labels on top unless the strip says otherwise, compact inputs without descriptions (the `compact` presentation flag), values in
 * the strong weight while reading. The designer canvas reuses `LayoutWrapperRaw`.
 */

/** The proposal a wrapper hands its fields: its own placement, the strip's `top` when unset, else none. */
function wrapperProposal(variant: WrapperVariant, labelPlacement: WidgetLabelPlacement | undefined): LabelPlacement | undefined {
    if (labelPlacement && labelPlacement !== 'inherit') return labelPlacement;
    if (!labelPlacement && variant === 'strip') return 'top';
    return undefined;
}

/**
 * Visual container around content. Unlike a fieldset it has no label and no
 * collapse — it just groups functions visually. New variants land here as
 * additional cases.
 */
export function LayoutWrapperRaw({ variant = 'card', labelPlacement, children }: { variant?: WrapperVariant; labelPlacement?: WidgetLabelPlacement; children: ReactNode }) {
    const mode = useDataContextById<PresentationValues>(presentation.key)?.mode;
    const content = (
        <FieldPresentationProvider
            labelPlacement={wrapperProposal(variant, labelPlacement)}
            // The strip draws the cells: no box around its values, compact inputs.
            fieldDesign={variant === 'strip' ? 'none' : undefined}
            compact={variant === 'strip' ? true : undefined}
        >
            {children}
        </FieldPresentationProvider>
    );
    if (variant === 'strip') {
        return <div className={styles.strip} data-wrapper-variant="strip" data-mode={mode ?? undefined}>{content}</div>;
    }
    if (variant === 'paper') {
        return <Paper sx={{ p: 2 }}>{content}</Paper>;
    }
    if (variant === 'outlined') {
        return <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 2 }}>{content}</Box>;
    }
    if (variant === 'plain') {
        return <Box sx={{ p: 2 }}>{content}</Box>;
    }
    // card (default)
    return <Card variant="outlined"><CardContent>{content}</CardContent></Card>;
}

/** Renderer for `slot.element`/layout-element `{ wrapper: { variant?, labelPlacement?, region } }`. */
export default function LayoutWrapper({ data, slotMap }: {
    data: ILayoutWrapperData;
    slotMap: Map<string, React.ReactNode>;
}) {
    return (
        <LayoutWrapperRaw variant={data.props.variant} labelPlacement={data.props.labelPlacement}>
            <LayoutRegion region={data.props.region} slotMap={slotMap} />
        </LayoutWrapperRaw>
    );
}
