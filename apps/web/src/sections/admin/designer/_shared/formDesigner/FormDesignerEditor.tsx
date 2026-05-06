import type { IField, ILayout } from 'herp-types';
import { Box, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { useState } from 'react';
import SidebarRight from '../../../../../ui/SidebarRight';
import { useSelection } from '../SelectionContext';
import { DesignerHistoryButtons } from '../DesignerHistoryButtons';
import {
    LayoutDesignerCanvas,
    LayoutDesignerBottomBar,
    LayoutDesignerSettings,
} from '../LayoutDesigner';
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
}: {
    entityFields: IField[];
    bundle: string;
    formLabel: string;
    embeddedItems: EmbeddedLayout[];
    templates: ILayout[];
    currentTemplateHid?: string;
    onSelectTemplate: (template: ILayout) => void;
    onSelectCustom: () => void;
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutDispatch = useLayoutDesignerDispatch();
    const [tab, setTab] = useState<'fields' | 'layout'>('fields');
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);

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
            </Box>

            <LayoutChooser
                open={layoutChooserOpen}
                onClose={() => setLayoutChooserOpen(false)}
                templates={templates}
                currentTemplateHid={currentTemplateHid}
                onSelectTemplate={onSelectTemplate}
                onSelectCustom={onSelectCustom}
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
                    <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                        {tab === 'fields'
                            ? <FieldsPalette fields={entityFields} bundle={bundle} embeddedItems={embeddedItems} />
                            : <LayoutPaletteItems />}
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
                        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                            <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                <LayoutDesignerCanvas />
                            </Box>
                            <LayoutDesignerBottomBar />
                        </Box>
                    </SidebarRight>
                </Box>
            </Box>
        </Box>
    );
}
