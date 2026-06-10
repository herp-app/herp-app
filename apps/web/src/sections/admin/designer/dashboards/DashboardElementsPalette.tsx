import { Box } from '@mui/material';
import { StandaloneElementPalette } from '../_shared/layout/standaloneElements';

/**
 * Left-rail palette for the DashboardDesigner. Dashboards host only the
 * standalone layout elements (text / display / view / timeline) — no entity
 * fields, no embedded layouts in v1. The element list is centralised in
 * standaloneElements.tsx. See notes/DASHBOARD_DESIGNER_PLAN.md.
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
