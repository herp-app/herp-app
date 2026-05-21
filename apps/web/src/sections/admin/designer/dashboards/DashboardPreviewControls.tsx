import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import {
    useDashboardPreview,
    useDashboardPreviewActions,
    type DashboardPreviewMode,
} from './DashboardPreviewContext';

/**
 * Header toggle for the DashboardDesigner: structure ↔ preview.
 *
 * No content picker — see `DashboardPreviewContext` for the rationale
 * (dashboards aren't bound to a record; each Display element fetches
 * itself).
 */
export function DashboardPreviewControls() {
    const { mode } = useDashboardPreview();
    const { setMode } = useDashboardPreviewActions();

    return (
        <ToggleButtonGroup
            size="small"
            exclusive
            value={mode}
            onChange={(_, next: DashboardPreviewMode | null) => {
                if (!next) return;
                setMode(next);
            }}
            sx={{ mr: 0.5 }}
        >
            <ToggleButton value="structure" sx={{ textTransform: 'none', py: 0.25 }}>
                <ViewModuleIcon sx={{ fontSize: 16, mr: 0.5 }} />
                Structure
            </ToggleButton>
            <ToggleButton value="preview" sx={{ textTransform: 'none', py: 0.25 }}>
                <VisibilityIcon sx={{ fontSize: 16, mr: 0.5 }} />
                Preview
            </ToggleButton>
        </ToggleButtonGroup>
    );
}
