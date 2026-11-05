import { Box } from '@mui/material';
import { StandaloneElementPalette } from '../_shared/layout/standaloneElements';

/**
 * @file Left-rail palette of the DashboardDesigner with the standalone layout
 * elements.
 */

/**
 * Left-rail palette for the DashboardDesigner. Dashboards host only the
 * standalone layout elements (text / display / view / timeline). There are no
 * entity fields and, for now, no embedded layouts. The element list lives in
 * standaloneElements.tsx.
 */
export function DashboardElementsPalette() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            <Box sx={{ flexGrow: 1, overflow: 'auto', minHeight: 0, p: 1 }}>
                <StandaloneElementPalette />
            </Box>
        </Box>
    );
}
