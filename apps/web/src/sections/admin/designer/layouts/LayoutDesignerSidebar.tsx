import type { HerpId, ISchema, IValues, PageAreaKind } from 'herp-types';
import { Divider, Icon, IconButton, Text, Tooltip } from "herp-ui";
import { useCallback, useMemo, useRef } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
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
import { PaletteCard } from '../_shared/field/PaletteCard';
import u from "../../../../ui/layout/utils.module.css";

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
    { type: 'region', icon: <Icon name="table_rows" size="md" />, label: 'Region (Stack)', description: 'A vertical stack region', regionLayout: 'stack' },
    { type: 'region', icon: <Icon name="view_column" size="md" />, label: 'Region (Grid)', description: 'A grid region with columns', regionLayout: 'grid' },
    { type: 'slot', icon: <Icon name="check_box_outline_blank" size="md" />, label: 'Slot', description: 'A placeholder for external components' },
    { type: 'heading', icon: <Icon name="title" size="md" />, label: 'Heading', description: 'A heading text element' },
    { type: 'tabs', icon: <Icon name="tab" size="md" />, label: 'Tabs', description: 'Multiple regions clickable by tabs' },
    { type: 'fieldset', icon: <Icon name="crop_free" size="md" />, label: 'Fieldset', description: 'Wraps a region with a label; collapsible + bordered/card variants' },
    { type: 'wrapper', icon: <Icon name="web_asset" size="md" />, label: 'Wrapper', description: 'Visually groups a region (card / paper / outlined)' },
    { type: 'fixToTop', icon: <Icon name="vertical_align_top" size="md" />, label: 'Fix to Top', description: 'Pins a region to the top on scroll' },
    { type: 'pageArea', pageArea: 'headerMedia', icon: <Icon name="wallpaper" size="md" />, label: 'Header media', description: 'Page area beside the page title (root only); stays inline in modals and embedded pages' },
    { type: 'pageArea', pageArea: 'headerMeta', icon: <Icon name="subtitles" size="md" />, label: 'Header meta line', description: 'Page area under the page title (root only); stays inline in modals and embedded pages' },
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
        <PaletteCard
            dragRef={setNodeRef}
            listeners={listeners}
            attributes={attributes}
            icon={item.icon}
            label={item.label}
            description={item.description}
            dragging={isDragging}
        />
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
        <div className={styles.paletteSidebar}>
            <div className={styles.paletteHeader}>
                <Text variant="subtitle2"><T>Layout Elements</T></Text>
                <div className={styles.paletteTools}>
                    <PageAreaPreviewToggle />
                    <Tooltip title="Advanced mode">
                        <IconButton
                            size="small"
                            onClick={() => dispatch({ type: 'TOGGLE_ADVANCED' })}
                            color={advancedMode ? 'primary' : 'default'}
                            aria-pressed={advancedMode}
                        >
                            <Icon name="tune" size="md" />
                        </IconButton>
                    </Tooltip>
                    <DesignerHistoryButtons />
                </div>
            </div>

            <Divider />

            <Text variant="label" color="muted">
                <T>Drag to add</T>
            </Text>
            <div className={styles.paletteCards}>
                {PALETTE_ITEMS.map((item) => (
                    <PaletteItem key={paletteItemKey(item)} item={item} />
                ))}
            </div>
        </div>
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
        <div>
            <Text className={`${u.mb1} ${u.block}`} variant="label" color="muted">
                <T>Layout Settings</T>
            </Text>
            <Form
                schema={schemaForForm}
                name="layoutGeneralSettings"
                hid={(_hid ?? '') as HerpId}
                values={values}
                onChange={handleChange}
                actionRef={actionRef}
            />
            {sidebarRail && <>
                <Divider className={styles.sectionDivider} />
                <SidebarRailSettings />
            </>}
        </div>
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
        <div className={styles.paletteList}>
            <Text variant="label" color="muted">
                <T>Element Settings</T>
            </Text>
            <LayoutDesignerElementSettings />
        </div>
    );
}
