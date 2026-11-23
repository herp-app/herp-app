import type { ILayout, IValues } from 'herp-types';
import { Button, IconButton } from "herp-ui";
import { Box, Link, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import T from '../../../../components/translation/Translation';
import SaveIcon from '@mui/icons-material/Save';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { useCallback, useState } from 'react';
import { queryClient } from '../../../../Initializer';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import { useChanges } from '../_shared/save/DesignerSave';
import { useSelection } from '../_shared/SelectionContext';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import DesignerSaveModal, { type SaveAction } from '../_shared/save/DesignerSaveModal';
import { useElementPlacer } from '../_shared/layout/ElementPlacer';
import type { SaveResult } from '../_shared/save/references';
import {
    placedReferenceHid,
    rotateRefInElement,
    type PlacedField,
} from '../_shared/layout/placedField';
import { useLayoutDesignerDispatch, useLayoutDesignerState } from '../layouts/LayoutDesignerContext';
import { DeleteDropZone } from '../layouts/LayoutDesignerBottomBar';
import {
    LayoutDesignerCanvas,
    LayoutDesignerSettings,
    useLayoutDesignerEditable,
} from '../_shared/layout/LayoutDesigner';
import { LayoutPaletteItems } from '../_shared/layout/LayoutPaletteItems';
import { PageAreaPreviewToggle } from '../_shared/layout/PageAreaPreviewToggle';
import LayoutChooser from '../_shared/layout/LayoutChooser';
import { PlacementSettings } from '../_shared/layout/PlacementSettings';
import { DashboardElementsPalette } from './DashboardElementsPalette';
import { DashboardPreviewControls } from './DashboardPreviewControls';
import DashboardSettingsSidebar from './DashboardSettingsSidebar';
import { useDesignerKeyboardShortcuts } from '../_shared/useDesignerKeyboardShortcuts';
import outer from "../../../../ui/spacing/outerSpacing.module.css";

/**
 * @file Dashboard Designer editor UI. Mirrors `DisplayDesignerEditor` minus the
 * Fields tab and the FieldEdit sidebar branch (dashboards host no field
 * placements). Single-panel left rail showing the standalone-element
 * palette plus — when a custom layout is editable — the structural
 * `LayoutPaletteItems`, page areas included (a dashboard page offers the
 * header and rail targets like a display page).
 *
 * Sidebar dispatch (top-to-bottom):
 *   1. `selectedPath` (LayoutDesigner) → `LayoutDesignerSettings`
 *   2. `selection.placementId` → `PlacementSettings`
 *   3. nothing → `DashboardSettingsSidebar`
 */
export function DashboardDesignerEditor({
    dashboardLabel,
    templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
    saveActions, dashboardMetadata, onMetadataChange,
}: {
    dashboardLabel: string;
    templates: ILayout[];
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
    saveActions?: SaveAction[];
    dashboardMetadata: { label?: string; name?: string; bundle?: string; description?: string };
    onMetadataChange: (next: IValues) => void;
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutEditable = useLayoutDesignerEditable();
    const layoutDispatch = useLayoutDesignerDispatch();
    const [tab, setTab] = useState<'elements' | 'layout'>('elements');
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;
    const placer = useElementPlacer<PlacedField>();

    const handleSaveSuccess = useCallback((results: SaveResult[]) => {
        const tempToReal = new Map<string, string>();
        for (const r of results) {
            if (r.tempHid && r.hid) tempToReal.set(r.tempHid, r.hid);
        }
        if (tempToReal.size > 0) {
            // Rotate refs in placed elements when temp hids were assigned
            // real hids by the save pipeline. Same idea as
            // DisplayDesignerEditor.handleSaveSuccess minus the widget
            // rotation (dashboards have no per-placement widget overrides
            // because there are no field placements).
            for (const el of placer.state.elements) {
                const refHid = placedReferenceHid(el);
                if (!refHid) continue;
                const realRefHid = tempToReal.get(refHid);
                if (!realRefHid) continue;
                placer.dispatch({
                    type: 'PLACED_UPDATE',
                    id: el.id,
                    data: { element: rotateRefInElement(el.element, realRefHid) },
                });
            }
        }
        // Skip `/fields/types` — see FormDesignerEditor for rationale.
        queryClient.invalidateQueries({
            predicate: (q) => String(q.queryKey?.[0] ?? '') !== '/fields/types',
        });
    }, [placer]);

    // ── Keyboard shortcuts ─────────────────────────────────────────────
    const { setSelection } = useSelection();
    useDesignerKeyboardShortcuts({
        onSave: useCallback(() => {
            if (hasChanges) setSaveModalOpen(true);
        }, [hasChanges]),
        onDeleteSelected: useCallback(() => {
            if (selectedPath) {
                layoutDispatch({ type: 'ELEMENT_REMOVE', path: selectedPath });
                return;
            }
            if (selection.placementId) {
                placer.dispatch({ type: 'PLACED_DELETE', id: selection.placementId });
                setSelection({});
            }
        }, [selectedPath, selection.placementId, layoutDispatch, placer, setSelection]),
        onEscape: useCallback(() => {
            if (selectedPath) layoutDispatch({ type: 'DESELECT' });
            if (selection.placementId) setSelection({});
        }, [selectedPath, selection.placementId, layoutDispatch, setSelection]),
    });

    return (
        <Section>
            <SectionHeader
                title={dashboardLabel || 'Dashboard Designer'}
                actions={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <DashboardPreviewControls />
                        <Tooltip title="Choose layout">
                            <IconButton size="small" onClick={() => setLayoutChooserOpen(true)}>
                                <ViewQuiltIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <PageAreaPreviewToggle />
                        <Tooltip title="Advanced mode">
                            <IconButton
                                size="small"
                                onClick={() => layoutDispatch({ type: 'TOGGLE_ADVANCED' })}
                                color={advancedMode ? 'primary' : 'default'}
                            >
                                <TuneIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                        <DesignerHistoryButtons />
                        <Button
                            size="small"
                            variant="contained"
                            startIcon={<SaveIcon />}
                            disabled={!hasChanges}
                            onClick={() => setSaveModalOpen(true)} className={outer.ml1}
                        >
                            Save
                            {hasChanges && (
                                <Typography component="span" variant="caption" sx={{ ml: 0.5, opacity: 0.85 }}>
                                    ({pendingChanges.length})
                                </Typography>
                            )}
                        </Button>
                    </Box>
                }
            />
            <SectionContent>
                <LayoutChooser
                    open={layoutChooserOpen}
                    onClose={() => setLayoutChooserOpen(false)}
                    templates={templates}
                    currentTemplateHid={currentTemplateHid}
                    onSelectTemplate={onSelectTemplate}
                    onSelectCustom={onSelectCustom}
                />

                <DesignerSaveModal
                    open={saveModalOpen}
                    onClose={() => setSaveModalOpen(false)}
                    actions={saveActions}
                    onSuccess={handleSaveSuccess}
                />

                <Box sx={{ display: 'flex', height: '100%', m: -2 }}>
                    <Box
                        sx={{
                            width: 280, minWidth: 280,
                            borderRight: 1, borderColor: 'divider',
                            bgcolor: 'background.paper',
                            display: 'flex', flexDirection: 'column',
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth">
                            <Tab value="elements" label="Elements" />
                            <Tab value="layout" label="Layout" />
                        </Tabs>
                        <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                            {tab === 'elements' && (
                                <DashboardElementsPalette />
                            )}
                            {tab === 'layout' && layoutEditable && (
                                <Box sx={{ flexGrow: 1, overflow: 'auto' }}><LayoutPaletteItems /></Box>
                            )}
                            {tab === 'layout' && !layoutEditable && (
                                <Box sx={{ p: 2, overflow: 'auto' }}>
                                    <Typography variant="body2" color="text.secondary">
                                        <T>Layout structure is locked while a template is selected.</T>
                                        {' '}
                                        <Link
                                            component="button"
                                            type="button"
                                            underline="hover"
                                            onClick={() => setLayoutChooserOpen(true)}
                                            sx={{ verticalAlign: 'baseline', cursor: 'pointer' }}
                                        >
                                            <T>Click here to change layout</T>
                                        </Link>
                                    </Typography>
                                </Box>
                            )}
                        </Box>
                        <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                            <DeleteDropZone />
                        </Box>
                    </Box>

                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                        <SidebarRight
                            id="dashboardDesignerSidebar"
                            open={true}
                            sidebar={
                                <Box onMouseDown={(e) => e.stopPropagation()} sx={{ p: 1 }}>
                                    {/* Sidebar dispatch — no FieldEdit branch because
                                        dashboards host no field placements. */}
                                    {selectedPath
                                        ? <LayoutDesignerSettings />
                                        : selection.placementId
                                            ? <PlacementSettings placementId={selection.placementId} />
                                            : <DashboardSettingsSidebar
                                                metadata={dashboardMetadata}
                                                onMetadataChange={onMetadataChange}
                                            />}
                                </Box>
                            }
                        >
                            <Box sx={{ flexGrow: 1, overflow: 'auto', height: '100%' }}>
                                <LayoutDesignerCanvas />
                            </Box>
                        </SidebarRight>
                    </Box>
                </Box>
            </SectionContent>
        </Section>
    );
}
