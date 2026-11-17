import { Box } from '@mui/material';
import type { SxProps, Theme } from '@mui/material';
import { useState } from 'react';
import { SectionPortalProvider } from './SectionPortalContext';

/**
 * @file Local portal target for section header actions, so an embedded view
 * shows its action buttons above itself and not in the host's header.
 */

/**
 * Local anchor for `SectionHeaderActions` portals.
 *
 * Components that render a runtime `<View>` (`LayoutView` inside
 * Dashboards / Displays, `ViewPreview` inside the View Designer) sit
 * underneath a host `SectionHeader`. The view shell publishes its
 * action buttons via `SectionHeaderActions`, which walks the nearest
 * `SectionPortalContext` and would otherwise land in the host's own
 * action slot (mixing several views' actions together, or pushing them
 * next to the designer's Save button).
 *
 * This wrapper provides a *local* portal target: it overrides
 * `SectionPortalContext` so child views portal into the element it
 * renders above them. Outside that wrapper nothing changes — top-level
 * `ViewSection` keeps using the host `SectionHeader`'s slot.
 */
export function ScopedSectionActions({
    children, anchorSx,
}: {
    children: React.ReactNode;
    /** Optional overrides for the anchor row (alignment, gap, …). */
    anchorSx?: SxProps<Theme>;
}) {
    const [host, setHost] = useState<HTMLDivElement | null>(null);
    return (
        <>
            <Box
                ref={setHost}
                sx={{
                    display: 'flex',
                    justifyContent: 'flex-end',
                    flexWrap: 'wrap',
                    gap: 1,
                    minHeight: 40,
                    // No actions portalled in: no empty 40px row above the embedded view.
                    '&:empty': { minHeight: 0 },
                    ...(anchorSx ?? {}),
                }}
            />
            <SectionPortalProvider container={host}>
                {children}
            </SectionPortalProvider>
        </>
    );
}
