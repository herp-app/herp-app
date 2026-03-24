import type { ReactNode } from 'react';
import { useState } from 'react';
import { Box, Divider, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import TuneIcon from '@mui/icons-material/Tune';
import { useElementPlacerState, useElementPlacerDispatch } from './ElementPlacerContext';
import { DeleteDropZone } from '../layouts/LayoutDesignerBottomBar';

enum SidebarTab {
    Elements = 0,
    Layout = 1,
}

export interface ElementPlacerLeftSidebarProps {
    /** Title displayed at the top of the sidebar */
    title: string;
    /** Label for the elements tab */
    elementsTabLabel?: string;
    /** Label for the layout tab */
    layoutTabLabel?: string;
    /** Content of the elements tab */
    renderElementsTab: () => ReactNode;
    /** Content of the layout tab */
    renderLayoutTab: () => ReactNode;
}

export default function ElementPlacerLeftSidebar({
    title,
    elementsTabLabel = 'Elements',
    layoutTabLabel = 'Layout',
    renderElementsTab,
    renderLayoutTab,
}: ElementPlacerLeftSidebarProps) {
    const { canUndo, canRedo, advancedMode, templateLayoutHid } = useElementPlacerState();
    const dispatch = useElementPlacerDispatch();
    const isTemplateMode = !!templateLayoutHid;
    const [activeTab, setActiveTab] = useState<SidebarTab>(SidebarTab.Elements);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'auto' }}>
            {/* Top bar: title + undo/redo + advanced toggle */}
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', p: 1, pb: 0 }}>
                <Typography variant="subtitle2">{title}</Typography>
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
                <Tab label={elementsTabLabel} value={SidebarTab.Elements} />
                <Tab label={layoutTabLabel} value={SidebarTab.Layout} />
            </Tabs>

            <Divider />

            <Box sx={{ flexGrow: 1, overflow: 'auto', p: 1 }}>
                {activeTab === SidebarTab.Elements && renderElementsTab()}
                {activeTab === SidebarTab.Layout && renderLayoutTab()}
            </Box>

            <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                <DeleteDropZone />
            </Box>
        </Box>
    );
}
