import type { ILayoutWrapperData, WrapperVariant } from 'herp-types';
import type { ReactNode } from 'react';
import { Box, Card, CardContent, Paper } from '@mui/material';
import LayoutRegion from './LayoutRegion';

/**
 * Visual container around content. Unlike a fieldset it has no label and no
 * collapse — it just groups functions visually. New variants land here as
 * additional cases.
 */
export function LayoutWrapperRaw({ variant = 'card', children }: { variant?: WrapperVariant; children: ReactNode }) {
    if (variant === 'paper') {
        return <Paper sx={{ p: 2 }}>{children}</Paper>;
    }
    if (variant === 'outlined') {
        return <Box sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 2 }}>{children}</Box>;
    }
    if (variant === 'plain') {
        return <Box sx={{ p: 2 }}>{children}</Box>;
    }
    // card (default)
    return <Card variant="outlined"><CardContent>{children}</CardContent></Card>;
}

/** Renderer for `slot.element`/layout-element `{ wrapper: { variant?, region } }`. */
export default function LayoutWrapper({ data, slotMap }: {
    data: ILayoutWrapperData;
    slotMap: Map<string, React.ReactNode>;
}) {
    return (
        <LayoutWrapperRaw variant={data.props.variant}>
            <LayoutRegion region={data.props.region} slotMap={slotMap} />
        </LayoutWrapperRaw>
    );
}
