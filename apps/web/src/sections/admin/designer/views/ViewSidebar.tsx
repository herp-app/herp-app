import type { FieldDesignMode, IView, IViewTableBlockSettings, IValues, ISavedViewFilter } from 'herp-types';
import {
    Box,
    Button,
    Chip,
    FormControlLabel,
    MenuItem,
    Stack,
    Switch,
    TextField,
    Typography,
} from '@mui/material';
import { useCallback, useMemo } from 'react';
import T, { useT } from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../utils/bundleDirectory';
import ViewSettingsSidebar from './ViewSettingsSidebar';
import { DefaultFilterSetting } from '../_shared/DefaultFilterSetting';
import { DefaultSortSetting } from './viewSidebar/DefaultSortSetting';
import { PredefinedFiltersSetting } from './PredefinedFiltersSetting';
import { LayoutFieldsetRaw } from '../../../../components/layout/components/LayoutFieldset';
import { useViewMenu } from './viewSidebar/useViewMenu';
import { extractActionHids } from './viewSidebar/extractActionHids';
import { TableColumnsEditor } from './viewSidebar/TableColumnsEditor';
import { KanbanBindingsEditor } from './viewSidebar/KanbanBindingsEditor';
import { KanbanColumnItemsEditor } from './viewSidebar/KanbanColumnItemsEditor';
import { CardListSidebar } from './viewSidebar/CardListSidebar';
import { ListDetailSidebar } from './viewSidebar/ListDetailSidebar';
import { ViewMenuBlock } from './viewSidebar/ViewMenuBlock';
import { ActionsList } from './viewSidebar/ActionsList';

/**
 * @file Right sidebar of the view designer: view type, the type's own bindings (table columns,
 * kanban, card list, list and detail), block settings, actions, filters and metadata (the editors
 * live in `viewSidebar/`). The filter editors get the entity's content type with the bundle name.
 */

type ViewKind = 'table' | 'kanban' | 'cardList' | 'listDetail';

const KIND_LABELS: Record<ViewKind, string> = {
    table: 'Table',
    kanban: 'Kanban',
    cardList: 'Card List',
    listDetail: 'List and detail',
};

export interface ViewSidebarProps {
    view: IView;
    /** Open the viewType-tile chooser modal. */
    onChangeViewType: () => void;
    /** Update a block-settings flag on the active variant. Typed as the table
     *  superset so the table-only `hideHeader` is allowed; for kanban only the
     *  shared flags are ever used. */
    onSettingsChange: (next: IViewTableBlockSettings) => void;
    /** Replace the view-level `actions` array. */
    onActionsChange: (next: string[]) => void;
    /** Replace the view-level always-appended default filter (JSON IFilter or ''). */
    onDefaultFilterChange: (next: string) => void;
    /** Replace the view's author-defined reusable filters. */
    onPredefinedFiltersChange: (next: ISavedViewFilter[]) => void;
    /** Replace the view-level default sort (JSON IListSort or ''). */
    onDefaultSortChange: (next: string) => void;
    /** Replace the view-level default record limit (number or undefined). */
    onDefaultLimitChange: (next: number | undefined) => void;
    /** Replace the view-level default field-design (box framing). */
    onDefaultFieldDesignChange: (next: FieldDesignMode | undefined) => void;
    /**
     * Replace the view's `viewType` shape — used by the column / kanban
     * editors to edit the active variant without each one re-implementing
     * the variantEdits plumbing.
     */
    onViewTypeChange: (next: IView['viewType']) => void;
    /** View-level metadata edits. */
    metadata: { label?: string; name?: string; bundle?: string; description?: string };
    onMetadataChange: (next: IValues) => void;
}

/**
 * Sidebar root — viewType chip + block-settings switches + actions list
 * + metadata. Drilldowns are gone (table columns + metadata moved inline)
 * so this file stays a thin composition layer; the actual editors live
 * next door in `viewSidebar/`.
 */
export default function ViewSidebar(props: ViewSidebarProps) {
    return <RootPanel {...props} />;
}

function RootPanel({
    view,
    onChangeViewType,
    onSettingsChange,
    onActionsChange,
    onDefaultFilterChange,
    onPredefinedFiltersChange,
    onDefaultSortChange,
    onDefaultLimitChange,
    onDefaultFieldDesignChange,
    onViewTypeChange,
    metadata,
    onMetadataChange,
}: ViewSidebarProps) {
    const t = useT();
    // The entity keeps its bundle as a hid. The type needs the bundle name, so there is no
    // type while the bundle list loads or when the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const filterContentType = useMemo<string | undefined>(
        () => entityContentTypeOf(view.entity, strictNameOf),
        [view.entity, strictNameOf],
    );
    const kind: ViewKind | undefined = view.viewType?.table
        ? 'table'
        : view.viewType?.kanban
            ? 'kanban'
            : view.viewType?.cardList
                ? 'cardList'
                : view.viewType?.listDetail
                    ? 'listDetail'
                    : undefined;
    const settings: IViewTableBlockSettings = ((kind === 'table'
        ? view.viewType?.table?.settings
        : kind === 'kanban'
            ? view.viewType?.kanban?.settings
            : kind === 'cardList'
                ? view.viewType?.cardList?.settings
                : kind === 'listDetail'
                    ? view.viewType?.listDetail?.settings
                    : undefined) ?? {}) as IViewTableBlockSettings;

    const handleSwitch = useCallback((key: keyof IViewTableBlockSettings) => (
        _e: unknown,
        checked: boolean,
    ) => {
        // Switch is positive ("Show X"); persisted flag is "disable X" — invert.
        onSettingsChange({ ...settings, [key]: !checked });
    }, [settings, onSettingsChange]);

    // Locate the menu that targets this view; actions hang underneath it.
    const { allMenus, viewMenu, viewMenuHid } = useViewMenu(view);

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
    const cardListItemActionHids = useMemo<string[]>(() => {
        const c = view.viewType?.cardList as undefined | { itemActions?: unknown };
        return extractActionHids(c?.itemActions as IView['actions'] | undefined);
    }, [view.viewType]);
    const handleCardListItemActionsChange = useCallback((next: string[]) => {
        const cardList = view.viewType?.cardList;
        if (!cardList) return;
        onViewTypeChange({
            ...view.viewType,
            cardList: { ...cardList, itemActions: next } as unknown as NonNullable<IView['viewType']['cardList']>,
        });
    }, [view.viewType, onViewTypeChange]);
    const listDetailItemActionHids = useMemo<string[]>(() => {
        const l = view.viewType?.listDetail as undefined | { itemActions?: unknown };
        return extractActionHids(l?.itemActions as IView['actions'] | undefined);
    }, [view.viewType]);
    const handleListDetailItemActionsChange = useCallback((next: string[]) => {
        const listDetail = view.viewType?.listDetail;
        if (!listDetail) return;
        onViewTypeChange({
            ...view.viewType,
            listDetail: { ...listDetail, itemActions: next } as unknown as NonNullable<IView['viewType']['listDetail']>,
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
                        label={kind ? <T>{KIND_LABELS[kind]}</T> : <T>None</T>}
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
            {kind === 'cardList' && (
                <LayoutFieldsetRaw _hid="" label="Card & columns" labelComponent="subtitle1">
                    <CardListSidebar view={view} onViewTypeChange={onViewTypeChange} />
                </LayoutFieldsetRaw>
            )}
            {kind === 'listDetail' && (
                <LayoutFieldsetRaw _hid="" label="List & detail" labelComponent="subtitle1">
                    <ListDetailSidebar view={view} onViewTypeChange={onViewTypeChange} />
                </LayoutFieldsetRaw>
            )}

            <LayoutFieldsetRaw _hid="" label="Menu" labelComponent="subtitle1">
                <Stack spacing={2}>
                    <ViewMenuBlock view={view} viewMenu={viewMenu} />
                    {/* Action editors always render. With a nav menu, new
                        actions auto-attach as its children; without one (e.g.
                        an embedded sub-table view) creation is disabled and the
                        editor only lets you reuse an existing action. */}
                    <ActionsList
                        bundle={view.bundle}
                        entityHid={getHid(view.entity?._hid) || undefined}
                        actions={extractActionHids(view.actions)}
                        onActionsChange={onActionsChange}
                        parentMenuHid={viewMenuHid}
                        allMenus={allMenus}
                    />
                    {kind === 'table' && (
                        <ActionsList
                            bundle={view.bundle}
                            entityHid={getHid(view.entity?._hid) || undefined}
                            actions={rowActionHids}
                            onActionsChange={handleRowActionsChange}
                            parentMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Row actions"
                            subtitle="Per-row buttons shown beside each table row."
                            suggestedActionKind="edit"
                        />
                    )}
                    {kind === 'kanban' && (
                        <ActionsList
                            bundle={view.bundle}
                            entityHid={getHid(view.entity?._hid) || undefined}
                            actions={itemActionHids}
                            onActionsChange={handleItemActionsChange}
                            parentMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Item actions"
                            subtitle="Per-card buttons shown on each kanban card."
                            suggestedActionKind="edit"
                        />
                    )}
                    {kind === 'cardList' && (
                        <ActionsList
                            bundle={view.bundle}
                            entityHid={getHid(view.entity?._hid) || undefined}
                            actions={cardListItemActionHids}
                            onActionsChange={handleCardListItemActionsChange}
                            parentMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Item actions"
                            subtitle="Per-card buttons shown on each card."
                            suggestedActionKind="edit"
                        />
                    )}
                    {kind === 'listDetail' && (
                        <ActionsList
                            bundle={view.bundle}
                            entityHid={getHid(view.entity?._hid) || undefined}
                            actions={listDetailItemActionHids}
                            onActionsChange={handleListDetailItemActionsChange}
                            parentMenuHid={viewMenuHid}
                            allMenus={allMenus}
                            title="Item actions"
                            subtitle="Per-item buttons shown on each list item."
                            suggestedActionKind="edit"
                        />
                    )}
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Display options" labelComponent="subtitle1">
                <Typography variant="caption" color="text.secondary">
                    <T>Toggle the filter bar, sorting, pagination and bulk operations.</T>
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
                    {/* With column sorting off, the user can't sort — expose the
                        fixed default sort that the view loads with. */}
                    {settings.disableSorting && (
                        <DefaultSortSetting
                            view={view}
                            value={view.defaultSort ?? ''}
                            onChange={onDefaultSortChange}
                        />
                    )}
                    <FormControlLabel
                        control={<Switch checked={!settings.disablePagination} onChange={handleSwitch('disablePagination')} />}
                        label={<T>Pagination</T>}
                    />
                    {/* With pagination off, the pager can't change the page size —
                        expose the fixed number of records to load. */}
                    {settings.disablePagination && (
                        <TextField
                            type="number"
                            size="small"
                            sx={{ mt: 1, maxWidth: 220 }}
                            label={<T>Limit (records to load)</T>}
                            value={view.defaultLimit ?? ''}
                            onChange={(e) => {
                                const raw = e.target.value;
                                if (raw === '') { onDefaultLimitChange(undefined); return; }
                                const n = parseInt(raw, 10);
                                onDefaultLimitChange(Number.isFinite(n) && n > 0 ? n : undefined);
                            }}
                            inputProps={{ min: 1 }}
                        />
                    )}
                    {/* Multi selection + bulk dropdown ("Select multiple" in the
                        filter bar). Pickers inject their own selection regardless. */}
                    <FormControlLabel
                        control={<Switch checked={!settings.disableBulkOperations} onChange={handleSwitch('disableBulkOperations')} />}
                        label={<T>Bulk operations</T>}
                    />
                    {/* A header row only exists in tables — don't offer this for
                        kanban even though `settings` is shared across view types. */}
                    {kind === 'table' && (
                        <FormControlLabel
                            control={<Switch checked={!settings.hideHeader} onChange={handleSwitch('hideHeader')} />}
                            label={<T>Header</T>}
                        />
                    )}
                    {/* Default box framing for every field rendered in this view
                        (table cells, kanban cards). A per-field override in the
                        layout wins. */}
                    <TextField
                        select
                        size="small"
                        sx={{ mt: 1.5, maxWidth: 260 }}
                        label={<T>Field design</T>}
                        value={view.defaultFieldDesign ?? ''}
                        onChange={(e) => onDefaultFieldDesignChange((e.target.value || undefined) as FieldDesignMode | undefined)}
                    >
                        <MenuItem value="">{t('Default (box when labelled)')}</MenuItem>
                        <MenuItem value="box">{t('Always in a box')}</MenuItem>
                        <MenuItem value="none">{t('No box (plain value)')}</MenuItem>
                    </TextField>
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Default filter" labelComponent="subtitle1">
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                    <T>Always applied (AND) and not shown in the filter bar. Values may reference the context, e.g. the record's id.</T>
                </Typography>
                <DefaultFilterSetting
                    contentType={filterContentType}
                    value={view.defaultFilter ?? ''}
                    onChange={onDefaultFilterChange}
                />
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Predefined filters" labelComponent="subtitle1">
                <PredefinedFiltersSetting
                    contentType={filterContentType}
                    value={view.predefinedFilters}
                    onChange={onPredefinedFiltersChange}
                />
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Metadata" labelComponent="subtitle1">
                <ViewSettingsSidebar metadata={metadata} onMetadataChange={onMetadataChange} />
            </LayoutFieldsetRaw>
        </Stack>
    );
}
