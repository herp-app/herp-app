import { useState } from 'react';
import { Box, Divider, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import TuneIcon from '@mui/icons-material/Tune';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import { DeleteDropZone } from '../layouts/LayoutDesignerBottomBar';
import FieldsPanel from './sidebar/FieldsPanel';
import LayoutPanel from './sidebar/LayoutPanel';

// ── Tabs ──────────────────────────────────────────────────────────────

enum SidebarTab {
    Fields = 0,
    Layout = 1,
}

export default function FormDesignerLeftSidebar({ onOpenLayoutChooser }: { onOpenLayoutChooser?: () => void }) {
    const { canUndo, canRedo, advancedMode, templateLayoutHid, activeSubLayout, subLayouts } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const effectiveTemplateHid = activeSubLayout
        ? subLayouts[activeSubLayout]?.templateLayoutHid
        : templateLayoutHid;
    const isTemplateMode = !!effectiveTemplateHid;
    const [activeTab, setActiveTab] = useState<SidebarTab>(SidebarTab.Fields);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto' }}>
            {/* Top bar: undo/redo + advanced toggle */}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1, pb: 0 }}>
                <Typography variant="subtitle2"><T>Form Designer</T></Typography>
                <Box>
                    {!isTemplateMode && (
                        <Tooltip title="Advanced mode">
                            <IconButton
                                size="small"
                                onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                                color={advancedMode ? 'primary' : 'default'}
                            >
                                <TuneIcon fontSize="small" />
                            </IconButton>
                        </Tooltip>
                    )}
                    <Tooltip title="Undo (Ctrl+Z)">
                        <span>
                            <IconButton size="small" disabled={!canUndo} onClick={() => dispatch({ type: 'UNDO' })}>
                                <UndoIcon fontSize="small" />
                            </IconButton>
                        </span>
                    </Tooltip>
                    <Tooltip title="Redo (Ctrl+Shift+Z)">
                        <span>
                            <IconButton size="small" disabled={!canRedo} onClick={() => dispatch({ type: 'REDO' })}>
                                <RedoIcon fontSize="small" />
                            </IconButton>
                        </span>
                    </Tooltip>
                </Box>
            </Box>

            <Tabs
                value={activeTab}
                onChange={(_, v) => setActiveTab(v)}
                variant="fullWidth"
                sx={{ minHeight: 36, '& .MuiTab-root': { minHeight: 36, py: 0.5 } }}
            >
                <Tab label={<T>Fields</T>} value={SidebarTab.Fields} />
                <Tab label={<T>Layout</T>} value={SidebarTab.Layout} />
            </Tabs>

            <Divider />

            <Box sx={{ flexGrow: 1, overflow: 'auto', p: 1 }}>
                {activeTab === SidebarTab.Fields && <FieldsPanel />}
                {activeTab === SidebarTab.Layout && <LayoutPanel onOpenLayoutChooser={onOpenLayoutChooser} />}
            </Box>

            <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                <DeleteDropZone />
            </Box>
        </Box>
    );
}
