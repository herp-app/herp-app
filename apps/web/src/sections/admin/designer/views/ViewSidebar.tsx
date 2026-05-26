import type { IField, IView, IViewBlockSettings, IValues } from 'herp-types';
import {
    Box,
    Button,
    Chip,
    Divider,
    FormControlLabel,
    IconButton,
    MenuItem,
    Popover,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import EditIcon from '@mui/icons-material/Edit';
import { useCallback, useMemo, useState } from 'react';
import T from '../../../../components/translation/Translation';
import MenuQuickCreate from '../menus/MenuQuickCreate';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';
import type { IMenu } from 'herp-types';
import ViewSettingsSidebar from './ViewSettingsSidebar';
import { SortableList } from './SortableList';
import { useFieldResolver } from '../_shared/field/FieldResolver';
import { LayoutFieldsetRaw } from '../../../../components/layout/components/LayoutFieldset';

/**
 * Locate the menu that targets this view + the menus map. Hoisted so
 * RootPanel and ColumnsPanel share the same lookup (used by their
 * respective `ActionsList` sections to set `lockedParent` and the
 * descendant-only chooser filter).
 */
function useViewMenu(view: IView) {
    const { data: allMenus } = useConfiguration<IMenu[]>('/menus');
    const viewHid = getHid(view._hid);
    const viewMenu = useMemo<IMenu | undefined>(() => {
        if (!allMenus || !viewHid) return undefined;
        // Normalise both sides — `target` can be a hid string, a populated
        // IValues with `_hid`, or a HerpId-shaped `{ _type, _objectId,
        // _value }` after the Fastify JSON round-trip. Using raw `String`
        // would collapse every object to `[object Object]` and match the
        // first menu it sees.
        const matches = (target: unknown): boolean => {
            const hid = getHid(target);
            return !!hid && hid === viewHid;
        };
        return allMenus.find((m) =>
            matches(m.action?.link) || matches(m.action?.edit) || matches(m.action?.display)
        );
    }, [allMenus, viewHid]);
    return { allMenus, viewMenu, viewMenuHid: viewMenu ? getHid(viewMenu._hid) || undefined : undefined };
}

export interface ViewSidebarProps {
    view: IView;
    /** Open the viewType-tile chooser modal. */
    onChangeViewType: () => void;
    /** Update an `IViewBlockSettings` flag on the active variant. */
    onSettingsChange: (next: IViewBlockSettings) => void;
    /** Replace the view-level `actions` array. */
    onActionsChange: (next: string[]) => void;
    /**
     * Replace the view's `viewType` shape — used by ColumnsPanel to edit
     * the active variant's columns / bindings without re-implementing the
     * variantEdits plumbing in every drilldown.
     */
    onViewTypeChange: (next: IView['viewType']) => void;
    /** View-level metadata edits. */
    metadata: { label?: string; name?: string; bundle?: string; description?: string };
    onMetadataChange: (next: IValues) => void;
}

/**
 * Sidebar root — viewType chip + Configure columns CTA + block-settings
 * switches + actions list + metadata link to drill into the settings
 * panel. Drilldowns swap the visible panel without unmounting their
 * own host so transient state (e.g. the metadata Form's actionRef) is
 * preserved across navigation.
 *
 * Column drilldown is a Phase 4 stub; the CTA is still wired so the
 * drilldown shell exists.
 */
export default function ViewSidebar({
    view,
    onChangeViewType,
    onSettingsChange,
    onActionsChange,
    onViewTypeChange,
    metadata,
    onMetadataChange,
}: ViewSidebarProps) {
    // All sections live on the root now — `LayoutFieldsetRaw` provides
    // collapsible separators. The old `columns` / `settings` drilldowns
    // are gone (table columns + metadata moved inline).
    return (
        <RootPanel
            view={view}
            onChangeViewType={onChangeViewType}
            onSettingsChange={onSettingsChange}
            onActionsChange={onActionsChange}
            onViewTypeChange={onViewTypeChange}
            metadata={metadata}
            onMetadataChange={onMetadataChange}
        />
    );
}

function RootPanel({
    view,
    onChangeViewType,
    onSettingsChange,
    onActionsChange,
    onViewTypeChange,
    metadata,
    onMetadataChange,
}: {
    view: IView;
    onChangeViewType: () => void;
    onSettingsChange: (next: IViewBlockSettings) => void;
    onActionsChange: (next: string[]) => void;
    onViewTypeChange: (next: IView['viewType']) => void;
    metadata: ViewSidebarProps['metadata'];
    onMetadataChange: ViewSidebarProps['onMetadataChange'];
}) {
    const kind: 'table' | 'kanban' | undefined = view.viewType?.table
        ? 'table'
        : view.viewType?.kanban
            ? 'kanban'
            : undefined;
    const settings: IViewBlockSettings = (kind === 'table'
        ? view.viewType?.table?.settings
        : kind === 'kanban'
            ? view.viewType?.kanban?.settings
            : undefined) ?? {};

    const handleSwitch = useCallback((key: keyof IViewBlockSettings) => (
        _e: unknown,
        checked: boolean,
    ) => {
        // Switch is positive ("Show X"); persisted flag is "disable X" — invert.
        onSettingsChange({ ...settings, [key]: !checked });
    }, [settings, onSettingsChange]);

    // Locate the menu that targets this view; actions hang underneath it.
    // The inline "Create menu entry" block (`ViewMenuBlock`), the toolbar
    // actions list, and the per-row / per-card action lists all share
    // this source of truth.
    const { allMenus, viewMenu, viewMenuHid } = useViewMenu(view);

    // Row / item action editors share the sidebar root now (keep all
    // menu-related wiring in one place). Their setter writes back into
    // the matching viewType variant's `rowActions` / `itemActions`.
    const rowActionHids = useMemo<string[]>(() => {
        const t = view.viewType?.table as undefined | { rowActions?: unknown };
        return extractActionHids(t?.rowActions as IView['actions'] | undefined);
    }, [view.viewType]);
    const itemActionHids = useMemo<string[]>(() => {
        const k = view.viewType?.kanban as undefined | { itemActions?: unknown };
        return extractActionHids(k?.itemActions as IView['actions'] | undefined);
    }, [view.viewType]);
    const handleRowActionsChange = useCallback((next: string[]) => {
        const table = view.viewType?.table;
        if (!table) return;
        onViewTypeChange({
            ...view.viewType,
            table: { ...table, rowActions: next } as unknown as NonNullable<IView['viewType']['table']>,
        });
    }, [view.viewType, onViewTypeChange]);
    const handleItemActionsChange = useCallback((next: string[]) => {
        const kanban = view.viewType?.kanban;
        if (!kanban) return;
        onViewTypeChange({
            ...view.viewType,
            kanban: { ...kanban, itemActions: next } as unknown as NonNullable<IView['viewType']['kanban']>,
        });
    }, [view.viewType, onViewTypeChange]);

    return (
        <Stack spacing={2} sx={{ p: 0 }}>
            {/* View-type chip sits at the very top, outside any fieldset
                — it's a context indicator, not a settings group. */}
            <Box>
                <Typography variant="caption" color="text.secondary">
                    <T>View type</T>
                </Typography>
                <Box sx={{ mt: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Chip
                        size="small"
                        label={kind ? <T>{kind === 'table' ? 'Table' : 'Kanban'}</T> : <T>None</T>}
                        color={kind ? 'primary' : 'default'}
                        variant={kind ? 'filled' : 'outlined'}
                    />
                    <Button size="small" onClick={onChangeViewType}>
                        <T>Change…</T>
                    </Button>
                </Box>
            </Box>

            {/* Section order is Columns → Menu → Display options →
                Metadata. Each `LayoutFieldsetRaw` brings its own
                collapsible header so the sidebar reads as discrete
                groups instead of a single long flow. */}
            {kind === 'table' && (
                <LayoutFieldsetRaw _hid="" label="Columns" labelComponent="subtitle1">
                    <TableColumnsEditor view={view} onViewTypeChange={onViewTypeChange} />
                </LayoutFieldsetRaw>
            )}
            {kind === 'kanban' && (
                <>
                    <LayoutFieldsetRaw _hid="" label="Columns" labelComponent="subtitle1">
                        <KanbanColumnItemsEditor view={view} onViewTypeChange={onViewTypeChange} />
                    </LayoutFieldsetRaw>
                    <LayoutFieldsetRaw _hid="" label="Card & sidebar" labelComponent="subtitle1">
                        <KanbanBindingsEditor view={view} onViewTypeChange={onViewTypeChange} />
                    </LayoutFieldsetRaw>
                </>
            )}

            <LayoutFieldsetRaw _hid="" label="Menu" labelComponent="subtitle1">
                <Stack spacing={2}>
                    <ViewMenuBlock view={view} viewMenu={viewMenu} />
                    {/* Action editors only appear once the view's nav
                        menu exists — they auto-attach as its children. */}
                    {viewMenuHid && (
                        <ActionsList
                            view={view}
                            actions={extractActionHids(view.actions)}
                            onActionsChange={onActionsChange}
                            viewMenuHid={viewMenuHid}
                            allMenus={allMenus}
                        />
                    )}
                    {viewMenuHid && kind === 'table' && (
                        <ActionsList
                            view={view}
                            actions={rowActionHids}
                            onActionsChange={handleRowActionsChange}
                            viewMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Row actions"
                            subtitle="Per-row buttons shown beside each table row."
                            suggestedActionKind="edit"
                        />
                    )}
                    {viewMenuHid && kind === 'kanban' && (
                        <ActionsList
                            view={view}
                            actions={itemActionHids}
                            onActionsChange={handleItemActionsChange}
                            viewMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Item actions"
                            subtitle="Per-card buttons shown on each kanban card."
                            suggestedActionKind="edit"
                        />
                    )}
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Display options" labelComponent="subtitle1">
                <Typography variant="caption" color="text.secondary">
                    <T>Toggle the filter bar, sorting and pagination.</T>
                </Typography>
                <Stack sx={{ mt: 1 }}>
                    <FormControlLabel
                        control={<Switch checked={!settings.disableFilter} onChange={handleSwitch('disableFilter')} />}
                        label={<T>Filter bar</T>}
                    />
                    <FormControlLabel
                        control={<Switch checked={!settings.disableSorting} onChange={handleSwitch('disableSorting')} />}
                        label={<T>Sorting</T>}
                    />
                    <FormControlLabel
                        control={<Switch checked={!settings.disablePagination} onChange={handleSwitch('disablePagination')} />}
                        label={<T>Pagination</T>}
                    />
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Metadata" labelComponent="subtitle1">
                <ViewSettingsSidebar metadata={metadata} onMetadataChange={onMetadataChange} />
            </LayoutFieldsetRaw>
        </Stack>
    );
}

/**
 * Table columns editor — list each column with a sortable toggle + remove
 * button, plus an "Add column" picker showing the entity's fields that
 * aren't already wired up.
 */
function TableColumnsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const table = view.viewType.table!;
    const columns = table.columns ?? [];
    const entityFields = view.entity?.fields as Record<string, { name?: string; label?: string; _hid?: unknown }> | undefined;

    const fieldHidFor = (col: typeof columns[number]): string | undefined => {
        const f = col.field as unknown;
        if (!f) return undefined;
        if (typeof f === 'string') return f;
        if (typeof f === 'object' && f !== null && '_hid' in f) {
            return String((f as { _hid: unknown })._hid);
        }
        return undefined;
    };

    const usedFieldHids = useMemo(() => {
        const set = new Set<string>();
        for (const c of columns) {
            const h = fieldHidFor(c);
            if (h) set.add(h);
        }
        return set;
    }, [columns]);

    const availableFields = useMemo(() => {
        if (!entityFields) return [];
        return Object.values(entityFields).filter((f) => {
            const hid = f._hid ? String(f._hid) : undefined;
            return hid && !usedFieldHids.has(hid);
        });
    }, [entityFields, usedFieldHids]);

    const updateColumns = (next: typeof columns) => {
        onViewTypeChange({ ...view.viewType, table: { ...table, columns: next } });
    };

    const handleAdd = (fieldHid: string) => {
        const field = entityFields && Object.values(entityFields).find((f) => String(f._hid) === fieldHid);
        if (!field) return;
        updateColumns([...columns, { field } as typeof columns[number]]);
    };
    const handleRemove = (idx: number) => {
        updateColumns(columns.filter((_, i) => i !== idx));
    };
    const handleToggleSortable = (idx: number, sortable: boolean) => {
        const next = columns.slice();
        next[idx] = { ...next[idx], sortable };
        updateColumns(next);
    };

    const columnKey = (col: typeof columns[number], idx: number): string => {
        const h = col.field && (col.field as { _hid?: unknown })._hid;
        return h ? String(h) : `col-${idx}`;
    };

    // "+" button anchors a popover with the available entity fields.
    // Clicking a field appends it as a new column. Mirrors the
    // ActionsList add-flow (button > popover > list) so the two
    // sections feel consistent.
    const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);

    return (
        <Stack spacing={1}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                    <T>Drag to reorder. Toggle sort per column.</T>
                </Typography>
                <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={(e) => setAddAnchor(e.currentTarget)}
                    disabled={availableFields.length === 0}
                >
                    <T>Add</T>
                </Button>
            </Box>
            {columns.length === 0 && (
                <Typography variant="caption" color="text.secondary">
                    <T>No columns yet — use the Add button.</T>
                </Typography>
            )}
            <SortableList
                items={columns}
                getId={(col) => columnKey(col, columns.indexOf(col))}
                onReorder={updateColumns}
                renderItem={(col, idx, dragHandleProps, rowProps) => {
                    const f = col.field as unknown as { name?: string; label?: string };
                    return (
                        <Box
                            ref={rowProps.ref}
                            style={rowProps.style}
                            sx={{
                                display: 'flex', alignItems: 'center', gap: 1,
                                p: 1, borderRadius: 1, border: 1, borderColor: 'divider',
                                bgcolor: 'background.paper',
                            }}
                        >
                            <Box
                                component="span"
                                {...dragHandleProps}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    color: 'text.secondary',
                                    cursor: 'grab',
                                    '&:active': { cursor: 'grabbing' },
                                }}
                            >
                                <DragIndicatorIcon fontSize="small" />
                            </Box>
                            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                <Typography variant="body2" noWrap>{f?.label || f?.name || '—'}</Typography>
                                <Typography variant="caption" color="text.secondary" noWrap>{f?.name}</Typography>
                            </Box>
                            <FormControlLabel
                                control={
                                    <Switch
                                        size="small"
                                        checked={!!col.sortable}
                                        onChange={(_, v) => handleToggleSortable(idx, v)}
                                    />
                                }
                                label={<Typography variant="caption"><T>Sort</T></Typography>}
                                sx={{ mr: 0 }}
                            />
                            <IconButton size="small" onClick={() => handleRemove(idx)}>
                                <CloseIcon fontSize="small" />
                            </IconButton>
                        </Box>
                    );
                }}
            />
            <Popover
                open={!!addAnchor}
                anchorEl={addAnchor}
                onClose={() => setAddAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
                <Stack spacing={0.25} sx={{ p: 1, minWidth: 220 }}>
                    {availableFields.length === 0 ? (
                        <Typography variant="caption" color="text.secondary" sx={{ p: 1 }}>
                            <T>All entity fields are already in use.</T>
                        </Typography>
                    ) : (
                        availableFields.map((f) => (
                            <Button
                                key={String(f._hid)}
                                size="small"
                                sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
                                onClick={() => {
                                    handleAdd(String(f._hid));
                                    setAddAnchor(null);
                                }}
                            >
                                {f.label || f.name}
                            </Button>
                        ))
                    )}
                </Stack>
            </Popover>
        </Stack>
    );
}

interface PickableResource { _hid: IValues['_hid']; label?: string; name?: string; bundle?: unknown; entity?: unknown }

/**
 * Card display + sidebar-edit-form pickers for the kanban view. Lives
 * in its own fieldset next to "Columns" — both bindings shape how a
 * card is rendered and edited, separate concern from the column list.
 */
function KanbanBindingsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const kanban = view.viewType?.kanban;
    if (!kanban) return null;

    const entityHid = getHid(view.entity?._hid);
    const formsEndpoint = entityHid
        ? `/forms?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : undefined;
    const displaysEndpoint = entityHid
        ? `/displays?filter={"_hid": "", "fields": {"entity": {"$eq": "${entityHid}"}}}`
        : undefined;
    const { data: formsResp } = useConfiguration<{ data: PickableResource[] }>(formsEndpoint);
    const { data: displaysResp } = useConfiguration<{ data: PickableResource[] }>(displaysEndpoint);

    const cardDisplayHid = getHid(kanban.cardDisplay) || undefined;
    const editFormHid = getHid(kanban.editForm) || undefined;

    const setBinding = <K extends 'cardDisplay' | 'editForm'>(key: K, hid: string) => {
        onViewTypeChange({
            ...view.viewType,
            kanban: {
                ...kanban,
                [key]: hid as unknown as typeof kanban[K],
            },
        });
    };

    return (
        <Stack spacing={2}>
            <TextField
                select
                size="small"
                fullWidth
                label={<T>Card display</T> as unknown as string}
                value={cardDisplayHid ?? ''}
                onChange={(e) => setBinding('cardDisplay', e.target.value)}
                SelectProps={{ displayEmpty: true }}
                helperText={<T>The display rendered on each card in the board.</T>}
            >
                <MenuItem value=""><em><T>Pick a display…</T></em></MenuItem>
                {(displaysResp?.data ?? []).map((d) => (
                    <MenuItem key={String(d._hid)} value={String(d._hid)}>
                        {d.label || d.name || String(d._hid)}
                    </MenuItem>
                ))}
            </TextField>
            <TextField
                select
                size="small"
                fullWidth
                label={<T>Sidebar edit form</T> as unknown as string}
                value={editFormHid ?? ''}
                onChange={(e) => setBinding('editForm', e.target.value)}
                SelectProps={{ displayEmpty: true }}
                helperText={<T>The form that opens in the right sidebar when a card is clicked.</T>}
            >
                <MenuItem value=""><em><T>Pick a form…</T></em></MenuItem>
                {(formsResp?.data ?? []).map((f) => (
                    <MenuItem key={String(f._hid)} value={String(f._hid)}>
                        {f.label || f.name || String(f._hid)}
                    </MenuItem>
                ))}
            </TextField>
        </Stack>
    );
}

/**
 * Editor for the kanban column-driver enum field's `items` map. Each
 * entry is a draggable row with a label input and a remove button.
 * Keys are derived from the label as camelCase (`To do` → `toDo`) so
 * the user only needs to type a label. The field is written back via
 * the DesignerStore so the diff produces a single `field:update` /
 * `field:create` per save.
 */
function KanbanColumnItemsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const resolver = useFieldResolver();
    // The kanban column-driver lives at two parallel addresses on the
    // edited view: `viewType.kanban.columns` (the runtime reads items
    // from here) and `entity.fields[<name>]` (the runtime resolves the
    // column → entity-field mapping via this). Prefer whichever is the
    // freshest populated object so edits round-trip cleanly.
    const kanbanField = view.viewType?.kanban?.columns as unknown;
    const fieldHid = getHid(kanbanField);

    const field = useMemo<IField | undefined>(() => {
        if (kanbanField && typeof kanbanField === 'object') return kanbanField as IField;
        if (!fieldHid) return undefined;
        const entityFields = view.entity?.fields as Record<string, IField> | undefined;
        if (entityFields) {
            for (const f of Object.values(entityFields)) {
                if (f && getHid((f as { _hid?: unknown })._hid) === fieldHid) return f;
            }
        }
        return undefined;
    }, [kanbanField, fieldHid, view.entity]);

    const items: Record<string, string> = useMemo(() => {
        const raw = (field as undefined | { items?: unknown })?.items;
        if (raw && typeof raw === 'object') return raw as Record<string, string>;
        return {};
    }, [field]);

    const entries = useMemo(() => Object.entries(items), [items]);

    const updateItems = useCallback((nextEntries: Array<[string, string]>) => {
        if (!field) return;
        const nextItems: Record<string, string> = {};
        for (const [k, v] of nextEntries) nextItems[k] = v;
        // The column field is required (every row lands in some column)
        // and the convention is "first item = default". Re-pin
        // `defaultValue` to the first key on every edit so reorders /
        // removes / renames don't leave it pointing at a stale key.
        const firstKey = nextEntries[0]?.[0];
        const updatedField = {
            ...field,
            items: nextItems,
            ...(firstKey ? { defaultValue: firstKey } : { defaultValue: undefined }),
        } as IField;
        // Two writes: (1) the change-set picks up the field via the
        // resolver as a `field:create`/`field:update`; (2) the
        // viewType's `kanban.columns` embed is replaced so the preview
        // re-renders against the new items immediately (without
        // waiting for a save round-trip).
        if (resolver) resolver.setField(updatedField);
        const kanban = view.viewType?.kanban;
        if (kanban) {
            onViewTypeChange({
                ...view.viewType,
                kanban: {
                    ...kanban,
                    columns: updatedField as unknown as NonNullable<IView['viewType']['kanban']>['columns'],
                } as NonNullable<IView['viewType']['kanban']>,
            });
        }
    }, [field, resolver, view.viewType, onViewTypeChange]);

    const handleReorder = (nextEntries: Array<[string, string]>) => updateItems(nextEntries);
    const handleRename = (oldKey: string, label: string) => {
        const next = entries.map(([k, v]): [string, string] => k === oldKey ? [k, label] : [k, v]);
        updateItems(next);
    };
    const handleKeyBlur = (oldKey: string, label: string) => {
        const candidate = labelToKey(label);
        if (!candidate || candidate === oldKey) return;
        // Avoid collisions with other keys.
        let finalKey = candidate;
        let n = 2;
        while (entries.some(([k]) => k !== oldKey && k === finalKey)) {
            finalKey = `${candidate}${n++}`;
        }
        const next = entries.map(([k, v]): [string, string] => k === oldKey ? [finalKey, v] : [k, v]);
        updateItems(next);
    };
    const handleRemove = (key: string) => {
        updateItems(entries.filter(([k]) => k !== key));
    };
    const handleAdd = () => {
        const base = 'newColumn';
        let key = base;
        let n = 2;
        while (entries.some(([k]) => k === key)) key = `${base}${n++}`;
        updateItems([...entries, [key, 'New column']]);
    };

    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                    <T>Each entry becomes a kanban column. Keys auto-derive from the label.</T>
                </Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={handleAdd}>
                    <T>Add</T>
                </Button>
            </Box>
            {entries.length === 0 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    <T>No columns yet.</T>
                </Typography>
            ) : (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                    <SortableList
                        items={entries}
                        getId={([key]) => key}
                        onReorder={handleReorder}
                        renderItem={([key, label], _i, dragHandleProps, rowProps) => (
                            <Box
                                ref={rowProps.ref}
                                style={rowProps.style}
                                sx={{
                                    display: 'flex', alignItems: 'center', gap: 0.5,
                                    px: 1, py: 0.5, borderRadius: 1,
                                    border: 1, borderColor: 'divider',
                                    bgcolor: 'background.paper',
                                }}
                            >
                                <Box
                                    component="span"
                                    {...dragHandleProps}
                                    sx={{
                                        display: 'flex', alignItems: 'center',
                                        color: 'text.secondary',
                                        cursor: 'grab',
                                        '&:active': { cursor: 'grabbing' },
                                    }}
                                >
                                    <DragIndicatorIcon fontSize="small" />
                                </Box>
                                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                    <TextField
                                        variant="standard"
                                        size="small"
                                        fullWidth
                                        value={label}
                                        onChange={(e) => handleRename(key, e.target.value)}
                                        onBlur={(e) => handleKeyBlur(key, e.target.value)}
                                        InputProps={{ disableUnderline: true }}
                                    />
                                    <Typography variant="caption" color="text.secondary" noWrap>
                                        {key}
                                    </Typography>
                                </Box>
                                <IconButton size="small" onClick={() => handleRemove(key)}>
                                    <CloseIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        )}
                    />
                </Stack>
            )}
        </Box>
    );
}

function labelToKey(label: string): string {
    const cleaned = label.replace(/[^a-zA-Z0-9\s]/g, '').split(/\s+/).filter(Boolean);
    if (cleaned.length === 0) return '';
    return cleaned
        .map((w, i) => i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
        .join('')
        .slice(0, 32);
}

function extractActionHids(actions: IView['actions']): string[] {
    if (!actions) return [];
    return actions
        .map((a) => getHid(a))
        .filter((hid): hid is string => !!hid);
}

/**
 * Inline create-menu-entry block. Lives directly above `ActionsList` so
 * the user sets up the view's menu first — actions then attach below as
 * children of that menu (clean breadcrumb chain).
 */
function ViewMenuBlock({ view, viewMenu }: { view: IView; viewMenu: IMenu | undefined }) {
    const [createOpen, setCreateOpen] = useState(false);
    const viewHid = String(view._hid);

    return (
        <Box>
            <Typography variant="caption" color="text.secondary">
                <T>The navigation entry that opens this view. Actions attach as its children.</T>
            </Typography>
            {viewMenu ? (
                <Box sx={{ mt: 1, p: 1, borderRadius: 1, bgcolor: 'action.hover' }}>
                    <Typography variant="body2">{viewMenu.label}</Typography>
                </Box>
            ) : (
                <Button
                    variant="contained"
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={() => setCreateOpen(true)}
                    sx={{ mt: 1 }}
                >
                    <T>Create menu entry</T>
                </Button>
            )}
            <MenuQuickCreate
                open={createOpen}
                onClose={() => setCreateOpen(false)}
                linkHid={viewHid}
                bundle={view.bundle}
                suggestedLabel={view.label}
                suggestedIcon="table_view"
                // View menus are normal navigation items, not hidden
                // actions — they need to surface in the left sidebar.
                defaultHiddenInLeftSidebar={false}
            />
        </Box>
    );
}

function ActionsList({
    view,
    actions,
    onActionsChange,
    viewMenuHid,
    allMenus,
    title = 'Actions',
    subtitle = 'Toolbar actions shown above the view.',
    suggestedActionKind = 'link',
}: {
    view: IView;
    actions: string[];
    onActionsChange: (next: string[]) => void;
    viewMenuHid: string | undefined;
    allMenus: IMenu[] | undefined;
    /** Override section title — same component is reused for row/item actions. */
    title?: string;
    subtitle?: string;
    /** Initial action arm selected in the create dialog. */
    suggestedActionKind?: 'link' | 'edit' | 'display';
}) {
    const [createOpen, setCreateOpen] = useState(false);
    // `editingMenu` doubles as the open flag for the edit dialog. The
    // create/edit flows share `MenuQuickCreate` — passing `editMenu`
    // flips it to PUT mode.
    const [editingMenu, setEditingMenu] = useState<IMenu | undefined>(undefined);

    const viewBundle = view.bundle;

    const menuFor = useCallback((hid: string): IMenu | undefined => {
        return allMenus?.find((x) => getHid(x._hid) === hid);
    }, [allMenus]);
    const labelFor = useCallback((hid: string): string => {
        return menuFor(hid)?.label ?? hid;
    }, [menuFor]);

    const handleRemove = (hid: string) => {
        onActionsChange(actions.filter((a) => a !== hid));
    };
    const handleAdd = (hid: string) => {
        if (actions.includes(hid)) return;
        onActionsChange([...actions, hid]);
    };

    // `viewMenuHid` is always set when this component renders — the
    // host (`RootPanel`) gates the whole list on its presence. The Add
    // button stays unconditional now.

    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Box>
                    <Typography variant="subtitle2"><T>{title}</T></Typography>
                    <Typography variant="caption" color="text.secondary">
                        <T>{subtitle}</T>
                    </Typography>
                </Box>
                <Button
                    size="small"
                    startIcon={<AddIcon />}
                    onClick={() => setCreateOpen(true)}
                >
                    <T>Add</T>
                </Button>
            </Box>
            {actions.length === 0 && (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    <T>No actions wired up.</T>
                </Typography>
            )}
            {actions.length > 0 && (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                    <SortableList
                        items={actions}
                        getId={(hid) => hid}
                        onReorder={onActionsChange}
                        renderItem={(hid, _i, dragHandleProps, rowProps) => (
                            <Box
                                ref={rowProps.ref}
                                style={rowProps.style}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 0.5,
                                    px: 1, py: 0.5,
                                    borderRadius: 1,
                                    border: 1,
                                    borderColor: 'divider',
                                    bgcolor: 'background.paper',
                                }}
                            >
                                <Box
                                    component="span"
                                    {...dragHandleProps}
                                    sx={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        color: 'text.secondary',
                                        cursor: 'grab',
                                        '&:active': { cursor: 'grabbing' },
                                    }}
                                >
                                    <DragIndicatorIcon fontSize="small" />
                                </Box>
                                <Typography variant="body2" sx={{ flexGrow: 1, minWidth: 0 }} noWrap>
                                    {labelFor(hid)}
                                </Typography>
                                <IconButton
                                    size="small"
                                    onClick={() => {
                                        const m = menuFor(hid);
                                        if (m) setEditingMenu(m);
                                    }}
                                    disabled={!menuFor(hid)}
                                    aria-label="edit"
                                >
                                    <EditIcon fontSize="small" />
                                </IconButton>
                                <IconButton size="small" onClick={() => handleRemove(hid)}>
                                    <CloseIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        )}
                    />
                </Stack>
            )}
            {viewMenuHid && (
                <MenuQuickCreate
                    open={createOpen}
                    onClose={() => setCreateOpen(false)}
                    // `linkHid` seeds the picker only; in target-editable
                    // mode the user picks a real target (Form / Display /
                    // Delete / …) — the view itself is rarely the action's
                    // target.
                    linkHid=""
                    actionKind={suggestedActionKind}
                    bundle={viewBundle}
                    suggestedIcon="play_arrow"
                    defaultHiddenInLeftSidebar={true}
                    lockedParent={viewMenuHid}
                    targetEditable
                    // Delete actions target an Entity (the row/card's
                    // content type). The view is bound to one entity,
                    // so we wire it through here — MenuQuickCreate
                    // can't infer it.
                    deleteEntityHid={getHid(view.entity?._hid) || undefined}
                    onCreated={(newHid) => {
                        if (newHid) handleAdd(newHid);
                    }}
                />
            )}
            {editingMenu && (
                <MenuQuickCreate
                    open={true}
                    onClose={() => setEditingMenu(undefined)}
                    // In edit mode `editMenu` overrides linkHid /
                    // actionKind / suggestions — pass placeholders for
                    // the rest.
                    linkHid=""
                    bundle={viewBundle}
                    targetEditable
                    deleteEntityHid={getHid(view.entity?._hid) || undefined}
                    editMenu={editingMenu}
                />
            )}
        </Box>
    );
}
