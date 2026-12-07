import { PreviewModeToggle } from '../_shared/toolbar/PreviewModeToggle';
import { useDashboardPreview, useDashboardPreviewActions } from './DashboardPreviewContext';

/**
 * @file Header toggle for the DashboardDesigner: structure ↔ preview (the shared kit
 * `PreviewModeToggle`, handover 10.10).
 *
 * No content picker — see `DashboardPreviewContext` for the rationale
 * (dashboards aren't bound to a record; each Display element fetches
 * itself).
 */
export function DashboardPreviewControls() {
    const { mode } = useDashboardPreview();
    const { setMode } = useDashboardPreviewActions();

    return <PreviewModeToggle value={mode} onChange={setMode} />;
}
