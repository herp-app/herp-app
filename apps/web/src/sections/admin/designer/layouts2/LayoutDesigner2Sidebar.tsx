import type { ISchema, IValues } from 'herp-types';
import { useCallback, useMemo, useRef } from 'react';
import { Box, Divider, Typography, IconButton, Tooltip } from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import { getUntrackedObject } from 'react-tracked';
import UndoIcon from '@mui/icons-material/Undo';
import RedoIcon from '@mui/icons-material/Redo';
import TuneIcon from '@mui/icons-material/Tune';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';
import TableRowsIcon from '@mui/icons-material/TableRows';
import TabIcon from '@mui/icons-material/Tab';
import UnfoldLessIcon from '@mui/icons-material/UnfoldLess';
import CropFreeIcon from '@mui/icons-material/CropFree';
import VerticalAlignTopIcon from '@mui/icons-material/VerticalAlignTop';
import TitleIcon from '@mui/icons-material/Title';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import T from '../../../../components/translation/Translation';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import {
    useLayoutDesigner2State,
    useLayoutDesigner2Dispatch,
    type Layout2ElementType,
} from './LayoutDesigner2Context';
import LayoutDesigner2ElementSettings from './LayoutDesigner2ElementSettings';

// ── Draggable palette item ────────────────────────────────────────────

interface IPaletteItem {
    type: Layout2ElementType;
    icon: React.ReactElement;
    label: string;
    description: string;
    regionLayout?: 'stack' | 'grid';
}

export const PALETTE_ITEMS: IPaletteItem[] = [
    { type: 'region', icon: <TableRowsIcon />, label: 'Region (Stack)', description: 'A vertical stack region', regionLayout: 'stack' },
    { type: 'region', icon: <ViewColumnIcon />, label: 'Region (Grid)', description: 'A grid region with columns', regionLayout: 'grid' },
    { type: 'slot', icon: <CheckBoxOutlineBlankIcon />, label: 'Slot', description: 'A placeholder for external components' },
    { type: 'heading', icon: <TitleIcon />, label: 'Heading', description: 'A heading text element' },
    { type: 'tabs', icon: <TabIcon />, label: 'Tabs', description: 'Multiple regions clickable by tabs' },
    { type: 'collapse', icon: <UnfoldLessIcon />, label: 'Collapse', description: 'Wraps a region into a collapsible section' },
    { type: 'fieldset', icon: <CropFreeIcon />, label: 'Fieldset', description: 'Wraps a region with a label' },
    { type: 'fixToTop', icon: <VerticalAlignTopIcon />, label: 'Fix to Top', description: 'Pins a region to the top on scroll' },
];

export { type IPaletteItem };

export function PaletteItem({ item }: { item: IPaletteItem }) {
    const paletteId = item.regionLayout ? `palette:${item.type}:${item.regionLayout}` : `palette:${item.type}`;
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: paletteId,
        data: { type: 'palette', elementType: item.type, regionLayout: item.regionLayout },
    });

    return (
        <Box
            ref={setNodeRef}
            {...listeners}
            {...attributes}
            sx={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 1.5,
                p: 1.5,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                cursor: 'grab',
                opacity: isDragging ? 0.4 : 1,
                bgcolor: 'background.paper',
                '&:hover': {
                    borderColor: 'primary.light',
                    bgcolor: 'action.hover',
                },
                transition: 'all 0.15s ease',
            }}
        >
            <Box sx={{ color: 'text.secondary', mt: 0.25 }}>{item.icon}</Box>
            <Box>
                <Typography variant="subtitle2">{item.label}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                    {item.description}
                </Typography>
            </Box>
        </Box>
    );
}

// ── Left Sidebar: Palette + Undo/Redo ────────────────────────────────

export function LayoutDesigner2PaletteSidebar() {
    const { canUndo, canRedo, advancedMode } = useLayoutDesigner2State();
    const dispatch = useLayoutDesigner2Dispatch();

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, p: 1.5, height: '100%', overflow: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="subtitle2"><T>Layout Elements</T></Typography>
                <Box>
                    <Tooltip title="Advanced mode">
                        <IconButton
                            size="small"
                            onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                            color={advancedMode ? 'primary' : 'default'}
                        >
                            <TuneIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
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

            <Divider />

            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Drag to add</T>
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {PALETTE_ITEMS.map((item) => (
                    <PaletteItem key={item.regionLayout ? `${item.type}-${item.regionLayout}` : item.type} item={item} />
                ))}
            </Box>
        </Box>
    );
}

// ── General Layout Settings (shown when no element selected) ─────────

function LayoutDesigner2GeneralSettings() {
    const { name, label, bundle, _hid, layoutSchema } = useLayoutDesigner2State();
    const dispatch = useLayoutDesigner2Dispatch();
    const actionRef = useRef<FormActionRef>(null);

    const schemaForForm: ISchema | null = useMemo(() => {
        const raw = getUntrackedObject(layoutSchema) ?? layoutSchema;
        if (!raw) return null;
        // Only keep name, label, bundle from the layout schema
        const schema: ISchema = {};
        if (raw.name) schema.name = raw.name;
        if (raw.label) schema.label = raw.label;
        if (raw.bundle) schema.bundle = raw.bundle;
        return schema;
    }, [layoutSchema]);

    const values: IValues = useMemo(() => ({
        _hid: _hid ?? '',
        name,
        label,
        bundle,
    }), [_hid, name, label, bundle]);

    const handleChange = useCallback((changedValues: IValues) => {
        dispatch({
            type: 'META_UPDATE',
            name: changedValues.name as string,
            label: changedValues.label as string,
            bundle: changedValues.bundle as string,
        });
    }, [dispatch]);

    if (!schemaForForm) return null;

    return (
        <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase', mb: 1, display: 'block' }}>
                <T>Layout Settings</T>
            </Typography>
            <Form
                schema={schemaForForm}
                name="layoutGeneralSettings"
                hid={_hid as any}
                values={values}
                onChange={handleChange}
                actionRef={actionRef}
            />
        </Box>
    );
}

// ── Right Sidebar: Element Settings ──────────────────────────────────

export default function LayoutDesigner2Sidebar() {
    const { selectedPath } = useLayoutDesigner2State();

    if (!selectedPath) {
        return <LayoutDesigner2GeneralSettings />;
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Element Settings</T>
            </Typography>
            <LayoutDesigner2ElementSettings />
        </Box>
    );
}
