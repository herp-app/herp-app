import type { HerpId, ISchema, IValues, PageAreaKind } from 'herp-types';
import { IconButton } from "herp-ui";
import { useCallback, useMemo, useRef } from 'react';
import { Box, Divider, Typography, Tooltip } from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import TuneIcon from '@mui/icons-material/Tune';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';
import TableRowsIcon from '@mui/icons-material/TableRows';
import TabIcon from '@mui/icons-material/Tab';
import CropFreeIcon from '@mui/icons-material/CropFree';
import WebAssetIcon from '@mui/icons-material/WebAsset';
import VerticalAlignTopIcon from '@mui/icons-material/VerticalAlignTop';
import TitleIcon from '@mui/icons-material/Title';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import WallpaperIcon from '@mui/icons-material/Wallpaper';
import SubtitlesIcon from '@mui/icons-material/Subtitles';
import T from '../../../../components/translation/Translation';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import {
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
    isSidebarRailPath,
    rootPageAreaKinds,
    type LayoutElementType,
} from './LayoutDesignerContext';
import SidebarRailSettings from './SidebarRailSettings';
import LayoutDesignerElementSettings from './LayoutDesignerElementSettings';
import { PageAreaPreviewToggle } from '../_shared/layout/PageAreaPreviewToggle';
import styles from './LayoutDesignerSidebar.module.css';

/**
 * @file Sidebars of the layout designer: the palette of layout elements (incl. the two root-only
 * page areas, disabled once placed), the legacy palette sidebar with its header toggles, the
 * general layout settings (with the sidebar rail's), the sidebar rail's settings when the rail is
 * selected on the canvas, and the selected element's settings.
 */

// ── Draggable palette item ────────────────────────────────────────────

interface IPaletteItem {
    type: LayoutElementType;
    icon: React.ReactElement;
    label: string;
    description: string;
    regionLayout?: 'stack' | 'grid';
    /** Page-area palette items: the area the new `pageArea` element gets. */
    pageArea?: PageAreaKind;
}

export const PALETTE_ITEMS: IPaletteItem[] = [
    { type: 'region', icon: <TableRowsIcon />, label: 'Region (Stack)', description: 'A vertical stack region', regionLayout: 'stack' },
    { type: 'region', icon: <ViewColumnIcon />, label: 'Region (Grid)', description: 'A grid region with columns', regionLayout: 'grid' },
    { type: 'slot', icon: <CheckBoxOutlineBlankIcon />, label: 'Slot', description: 'A placeholder for external components' },
    { type: 'heading', icon: <TitleIcon />, label: 'Heading', description: 'A heading text element' },
    { type: 'tabs', icon: <TabIcon />, label: 'Tabs', description: 'Multiple regions clickable by tabs' },
    { type: 'fieldset', icon: <CropFreeIcon />, label: 'Fieldset', description: 'Wraps a region with a label; collapsible + bordered/card variants' },
    { type: 'wrapper', icon: <WebAssetIcon />, label: 'Wrapper', description: 'Visually groups a region (card / paper / outlined)' },
    { type: 'fixToTop', icon: <VerticalAlignTopIcon />, label: 'Fix to Top', description: 'Pins a region to the top on scroll' },
    { type: 'pageArea', pageArea: 'headerMedia', icon: <WallpaperIcon />, label: 'Header media', description: 'Page area beside the page title (root only); stays inline in modals and embedded pages' },
    { type: 'pageArea', pageArea: 'headerMeta', icon: <SubtitlesIcon />, label: 'Header meta line', description: 'Page area under the page title (root only); stays inline in modals and embedded pages' },
];

export { type IPaletteItem };

/** Stable React key of a palette item (two region items and two page-area items share a type). */
export function paletteItemKey(item: IPaletteItem): string {
    return `${item.type}-${item.regionLayout ?? item.pageArea ?? ''}`;
}

export function PaletteItem({ item }: { item: IPaletteItem }) {
    const { root } = useLayoutDesignerState();
    const variant = item.regionLayout ?? item.pageArea;
    const paletteId = variant ? `palette:${item.type}:${variant}` : `palette:${item.type}`;
    // A page area exists at most once per area: its palette item is off once the root holds it.
    const placed = !!item.pageArea && rootPageAreaKinds(root).has(item.pageArea);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: paletteId,
        data: { type: 'palette', elementType: item.type, regionLayout: item.regionLayout, pageArea: item.pageArea },
        disabled: placed,
    });

    const card = (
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

    if (!placed) return card;
    return (
        <Tooltip title={<T>Already placed</T>} placement="right">
            <div className={styles.placed} aria-disabled="true">{card}</div>
        </Tooltip>
    );
}

// ── Left Sidebar: Palette + Undo/Redo ────────────────────────────────

export function LayoutDesignerPaletteSidebar() {
    const { advancedMode } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, p: 1.5, height: '100%', overflow: 'auto' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="subtitle2"><T>Layout Elements</T></Typography>
                <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <PageAreaPreviewToggle />
                    <Tooltip title="Advanced mode">
                        <IconButton
                            size="small"
                            onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                            color={advancedMode ? 'primary' : 'default'}
                        >
                            <TuneIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                    <DesignerHistoryButtons />
                </Box>
            </Box>

            <Divider />

            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Drag to add</T>
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {PALETTE_ITEMS.map((item) => (
                    <PaletteItem key={paletteItemKey(item)} item={item} />
                ))}
            </Box>
        </Box>
    );
}

// ── General Layout Settings (shown when no element selected) ─────────

function LayoutDesignerGeneralSettings({ sidebarRail }: { sidebarRail: boolean }) {
    const { name, label, bundle, _hid, layoutSchema } = useLayoutDesignerState();
    const dispatch = useLayoutDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const schemaForForm: ISchema | null = useMemo(() => {
        const raw = layoutSchema;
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
                hid={(_hid ?? '') as HerpId}
                values={values}
                onChange={handleChange}
                actionRef={actionRef}
            />
            {sidebarRail && <>
                <Divider sx={{ my: 2 }} />
                <SidebarRailSettings />
            </>}
        </Box>
    );
}

// ── Right Sidebar: Element Settings ──────────────────────────────────

/**
 * The settings of the selected element, or the layout's settings when nothing is selected.
 * `sidebarRail={false}` for a layout whose canvas draws no rail (an embedded document layout):
 * its settings then leave the rail out.
 */
export default function LayoutDesignerSidebar({ sidebarRail = true }: { sidebarRail?: boolean } = {}) {
    const { selectedPath } = useLayoutDesignerState();

    if (!selectedPath) {
        return <LayoutDesignerGeneralSettings sidebarRail={sidebarRail} />;
    }
    // The rail selected on the canvas: its settings (also in the form, display and dashboard designers).
    if (isSidebarRailPath(selectedPath)) {
        return <SidebarRailSettings />;
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                <T>Element Settings</T>
            </Typography>
            <LayoutDesignerElementSettings />
        </Box>
    );
}
