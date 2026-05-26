import { Box, Typography } from '@mui/material';
import { LayoutElementDraggable } from '../_shared/field/FieldDraggables';

/**
 * Left-rail palette for the DashboardDesigner. Dashboards host only the
 * standalone layout elements (text / display / view) — no entity fields,
 * no embedded layouts in v1. See notes/DASHBOARD_DESIGNER_PLAN.md.
 */
export function DashboardElementsPalette() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
            <Box sx={{ flexGrow: 1, overflow: 'auto', minHeight: 0, p: 1 }}>
                <Typography variant="overline" sx={{ px: 0.5, display: 'block' }}>
                    Layout Elements
                </Typography>
                <LayoutElementDraggable kind="text" />
                <LayoutElementDraggable kind="display" />
                <LayoutElementDraggable kind="view" />
            </Box>
        </Box>
    );
}
