import type { IField, ILayout } from 'herp-types';
import { Box, Button, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { useCallback, useState } from 'react';
import { queryClient } from '../../../../../Initializer';
import SidebarRight from '../../../../../ui/SidebarRight';
import { useChanges } from '../DesignerSave';
import { useSelection } from '../SelectionContext';
import { DesignerHistoryButtons } from '../DesignerHistoryButtons';
import DesignerSaveModal, { type SaveAction } from '../DesignerSaveModal';
import { useElementPlacer } from '../ElementPlacer';
import type { SaveResult } from '../references';
import type { PlacedField } from './types';
import {
    LayoutDesignerCanvas,
    LayoutDesignerSettings,
} from '../LayoutDesigner';
import { DeleteDropZone } from '../../layouts/LayoutDesignerBottomBar';
import { useLayoutDesignerDispatch, useLayoutDesignerState } from '../../layouts/LayoutDesignerContext';
import { LayoutPaletteItems } from '../LayoutPaletteItems';
import FieldEdit from '../FieldEdit';
import { FieldsPalette } from './FieldsPalette';
import LayoutChooser from './LayoutChooser';
import type { EmbeddedLayout } from './types';

/**
 * Top-bar (form label + advanced toggle + undo/redo) and three-pane editor
 * (left palette tabs · center canvas · right context-aware sidebar).
 *
 * Sidebar resolution: `selectedPath` (LayoutDesigner) wins over
 * `selection.fieldHid` (FormDesigner) — clicking a layout element switches
 * the sidebar to layout settings; clicking a field clears the layout
 * selection (see FieldChip) and shows FieldEdit.
 */
export function FormDesignerEditor({
    entityFields, bundle, formLabel, embeddedItems,
    templates, currentTemplateHid, onSelectTemplate, onSelectCustom,
    saveActions,
}: {
    entityFields: IField[];
    bundle: string;
    formLabel: string;
    embeddedItems: EmbeddedLayout[];
    templates: ILayout[];
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
    saveActions?: SaveAction[];
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutDispatch = useLayoutDesignerDispatch();
    const [tab, setTab] = useState<'fields' | 'layout'>('fields');
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;
    const placer = useElementPlacer<PlacedField>();

    // After a successful save: walk the temp→real hid map from the results,
    // remap any placement still keyed by a tempHid, and invalidate the form
    // query so the canvas picks up the freshly persisted entity fields.
    const handleSaveSuccess = useCallback((results: SaveResult[]) => {
        const tempToReal = new Map<string, string>();
        for (const r of results) {
            if (r.tempHid && r.hid) tempToReal.set(r.tempHid, r.hid);
        }
        if (tempToReal.size > 0) {
            for (const el of placer.state.elements) {
                const realHid = tempToReal.get(el.fieldHid);
                if (realHid) {
                    placer.dispatch({
                        type: 'PLACED_UPDATE',
                        id: el.id,
                        data: { fieldHid: realHid },
                    });
                }
            }
        }
        // Invalidate the form's React-Query cache so useConfiguration in the
        // FormDesignerLoader refetches with the persistent entity/layout.
        queryClient.invalidateQueries();
    }, [placer]);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', m: -2 }}>
            <Box
                sx={{
                    display: 'flex', alignItems: 'center', gap: 1,
                    px: 2, py: 1, borderBottom: 1, borderColor: 'divider',
                    bgcolor: 'background.paper',
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <Typography variant="body2">{formLabel}</Typography>
                <Box sx={{ flexGrow: 1 }} />
                <Tooltip title="Choose layout">
                    <IconButton size="small" onClick={() => setLayoutChooserOpen(true)}>
                        <ViewQuiltIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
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
                    onClick={() => setSaveModalOpen(true)}
                >
                    Save
                    {hasChanges && (
                        <Typography component="span" variant="caption" sx={{ ml: 0.5, opacity: 0.85 }}>
                            ({pendingChanges.length})
                        </Typography>
                    )}
                </Button>
            </Box>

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

            <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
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
                        <Tab value="fields" label="Fields" />
                        <Tab value="layout" label="Layout" />
                    </Tabs>
                    {/* Tab-content area: FieldsPalette manages its own internal
                        scroll (sticky sub-tabs + search); LayoutPaletteItems is
                        a flat list, just wrap with overflow:auto. */}
                    <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                        {tab === 'fields'
                            ? <FieldsPalette fields={entityFields} bundle={bundle} embeddedItems={embeddedItems} />
                            : <Box sx={{ flexGrow: 1, overflow: 'auto' }}><LayoutPaletteItems /></Box>}
                    </Box>
                    {/* Delete drop zone — sticky at sidebar bottom; previously
                        a full-width bar under the canvas. Compact placement
                        keeps the canvas free for layout work. */}
                    <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                        <DeleteDropZone />
                    </Box>
                </Box>

                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <SidebarRight
                        id="formDesignerSidebar"
                        open={true}
                        sidebar={
                            <Box onMouseDown={(e) => e.stopPropagation()} sx={{ p: 1 }}>
                                {selection.fieldHid && !selectedPath
                                    ? <FieldEdit hid={selection.fieldHid} />
                                    : <LayoutDesignerSettings />}
                            </Box>
                        }
                    >
                        <Box sx={{ flexGrow: 1, overflow: 'auto', height: '100%' }}>
                            <LayoutDesignerCanvas />
                        </Box>
                    </SidebarRight>
                </Box>
            </Box>
        </Box>
    );
}
