import type { IMenu, IView, IViewTableBlockSettings, IValues, ISavedViewFilter, ViewTypeKey } from 'herp-types';
import { Button, Text } from "herp-ui";
import {
    Box,
    Chip,
    FormControlLabel,
    Stack,
    Switch,
    TextField,
} from '@mui/material';
import { useCallback, useMemo } from 'react';
import T from '../../../../components/translation/Translation';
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
import { ViewMenuBlock } from './viewSidebar/ViewMenuBlock';
import { ActionsList } from './viewSidebar/ActionsList';
import { VIEW_TYPE_DESIGNERS, designerViewTypeKeyOf, type ViewSharedSwitchKey } from './viewTypeDesigner';
import { VIEW_TYPE_EDITORS } from './viewTypeEditors';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Right sidebar of the view designer: view type, the type's own editors, block settings,
 * actions, filters and metadata (the editors live in `viewSidebar/`). What a view type shows here
 * comes from the view type registry (viewTypeDesigner.ts and viewTypeEditors.ts).
 * A view type can hide shared switches it has no use for (hiddenSharedSwitches), then the
 * default sort or the limit below them is hidden too.
 * The filter editors get the entity's content type with the bundle name.
 */

const ALL_SWITCHES_CAPTION = 'Toggle the filter bar, sorting, pagination and bulk operations.';

/** The text above the display options. It names only the shared switches the view type shows. */
function displayOptionsCaption(hidden: ReadonlyArray<ViewSharedSwitchKey>): string {
    if (hidden.length === 0) return ALL_SWITCHES_CAPTION;
    if (hidden.length === 2 && hidden.includes('disableSorting') && hidden.includes('disablePagination')) {
        return 'Toggle the filter bar and bulk operations.';
    }
    return 'Toggle the options of this view type.';
}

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
    onViewTypeChange,
    metadata,
    onMetadataChange,
}: ViewSidebarProps) {
    // The entity keeps its bundle as a hid. The type needs the bundle name, so there is no
    // type while the bundle list loads or when the list does not know the bundle.
    const { strictNameOf } = useBundleDirectory();
    const filterContentType = useMemo<string | undefined>(
        () => entityContentTypeOf(view.entity, strictNameOf),
        [view.entity, strictNameOf],
    );
    const kind = designerViewTypeKeyOf(view);
    const designer = kind ? VIEW_TYPE_DESIGNERS[kind] : undefined;
    // Typed as the table settings, they have all flags a switch of a view type can write.
    const settings: IViewTableBlockSettings = ((kind ? view.viewType?.[kind]?.settings : undefined) ?? {}) as IViewTableBlockSettings;

    const handleSwitch = useCallback((key: keyof IViewTableBlockSettings) => (
        _e: unknown,
        checked: boolean,
    ) => {
        // Switch is positive ("Show X"); persisted flag is "disable X" — invert.
        onSettingsChange({ ...settings, [key]: !checked });
    }, [settings, onSettingsChange]);

    const hidden = designer?.hiddenSharedSwitches ?? [];
    const shows = (key: ViewSharedSwitchKey) => !hidden.includes(key);

    // Locate the menu that targets this view; actions hang underneath it.
    const { allMenus, viewMenu, viewMenuHid } = useViewMenu(view);

    return (
        <Stack spacing={2} sx={{ p: 0 }}>
            {/* View-type chip sits at the very top, outside any fieldset
                — it's a context indicator, not a settings group. */}
            <Box>
                <Text variant="caption" color="muted">
                    <T>View type</T>
                </Text>
                <Box sx={{ mt: 0.5, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Chip
                        size="small"
                        label={designer ? <T>{designer.label}</T> : <T>None</T>}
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
            {kind && VIEW_TYPE_EDITORS[kind].sidebar.map((section) => (
                // The key holds the view type, so another view type gets new fieldsets.
                <LayoutFieldsetRaw key={`${kind}:${section.label}`} _hid="" label={section.label} labelComponent="subtitle1">
                    <section.Editor view={view} onViewTypeChange={onViewTypeChange} />
                </LayoutFieldsetRaw>
            ))}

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
                    {kind && designer?.actionLists.map((list) => (
                        <ViewTypeActionsList
                            key={`${kind}:${list.key}`}
                            view={view}
                            kind={kind}
                            actionsKey={list.key}
                            title={list.title}
                            subtitle={list.subtitle}
                            onViewTypeChange={onViewTypeChange}
                            parentMenuHid={viewMenuHid}
                            allMenus={allMenus}
                        />
                    ))}
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Display options" labelComponent="subtitle1">
                <Text variant="caption" color="muted">
                    <T>{displayOptionsCaption(hidden)}</T>
                </Text>
                <Stack sx={{ mt: 1 }}>
                    {shows('disableFilter') && (
                        <FormControlLabel
                            control={<Switch checked={!settings.disableFilter} onChange={handleSwitch('disableFilter')} />}
                            label={<T>Filter bar</T>}
                        />
                    )}
                    {shows('disableSorting') && (
                        <FormControlLabel
                            control={<Switch checked={!settings.disableSorting} onChange={handleSwitch('disableSorting')} />}
                            label={<T>Sorting</T>}
                        />
                    )}
                    {/* With column sorting off, the user can't sort — expose the
                        fixed default sort that the view loads with. */}
                    {shows('disableSorting') && settings.disableSorting && (
                        <DefaultSortSetting
                            view={view}
                            value={view.defaultSort ?? ''}
                            onChange={onDefaultSortChange}
                        />
                    )}
                    {shows('disablePagination') && (
                        <FormControlLabel
                            control={<Switch checked={!settings.disablePagination} onChange={handleSwitch('disablePagination')} />}
                            label={<T>Pagination</T>}
                        />
                    )}
                    {/* With pagination off, the pager can't change the page size —
                        expose the fixed number of records to load. */}
                    {shows('disablePagination') && settings.disablePagination && (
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
                    {shows('disableBulkOperations') && (
                        <FormControlLabel
                            control={<Switch checked={!settings.disableBulkOperations} onChange={handleSwitch('disableBulkOperations')} />}
                            label={<T>Bulk operations</T>}
                        />
                    )}
                    {/* The switches only this view type has, e.g. the header row of a table. */}
                    {designer?.settingSwitches?.map((item) => (
                        <FormControlLabel
                            key={item.key}
                            control={<Switch checked={!settings[item.key]} onChange={handleSwitch(item.key)} />}
                            label={<T>{item.label}</T>}
                        />
                    ))}
                </Stack>
            </LayoutFieldsetRaw>

            <LayoutFieldsetRaw _hid="" label="Default filter" labelComponent="subtitle1">
                <Text className={`${u.block} ${u.mb1}`} variant="caption" color="muted">
                    <T>Always applied (AND) and not shown in the filter bar. Values may reference the context, e.g. the record's id.</T>
                </Text>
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

/**
 * One action list of the view type, e.g. the row actions of a table. It reads the menus from
 * the configuration of the view type and writes a changed list back under the same key.
 */
function ViewTypeActionsList({
    view,
    kind,
    actionsKey,
    title,
    subtitle,
    onViewTypeChange,
    parentMenuHid,
    allMenus,
}: {
    view: IView;
    kind: ViewTypeKey;
    /** The key in the configuration of the view type that holds the menus. */
    actionsKey: string;
    title: string;
    subtitle: string;
    onViewTypeChange: (next: IView['viewType']) => void;
    parentMenuHid?: string;
    allMenus: IMenu[] | undefined;
}) {
    const config = view.viewType?.[kind] as undefined | Record<string, unknown>;
    const actionHids = useMemo<string[]>(
        () => extractActionHids(config?.[actionsKey] as IView['actions'] | undefined),
        [config, actionsKey],
    );
    const handleActionsChange = useCallback((next: string[]) => {
        if (!config) return;
        onViewTypeChange({
            ...view.viewType,
            [kind]: { ...config, [actionsKey]: next },
        });
    }, [view.viewType, config, kind, actionsKey, onViewTypeChange]);

    return (
        <ActionsList
            bundle={view.bundle}
            entityHid={getHid(view.entity?._hid) || undefined}
            actions={actionHids}
            onActionsChange={handleActionsChange}
            parentMenuHid={parentMenuHid}
            allMenus={allMenus}
            title={title}
            subtitle={subtitle}
            suggestedActionKind="edit"
        />
    );
}
