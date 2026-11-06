import type { FieldDesignMode, IView, IViewTableBlockSettings, IValues, IEntity, ISavedViewFilter } from 'herp-types';
import { Box, Button, Typography } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import { useCallback, useMemo, useState } from 'react';
import { queryClient } from '../../../../Initializer';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import SidebarRight from '../../../../ui/SidebarRight';
import T from '../../../../components/translation/Translation';
import { useChanges, useDesignerSave } from '../_shared/save/DesignerSave';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import DesignerSaveModal, { type SaveAction } from '../_shared/save/DesignerSaveModal';
import { DataContextProvider } from '../../../../app/dataContext/DataContext';
import { ViewSync } from './ViewSync';
import { ViewPreview } from './ViewPreview';
import ViewSidebar from './ViewSidebar';
import ViewTypeChooser, { ViewTypeTileGrid } from './ViewTypeChooser';
import type { ViewTypeKind } from './ViewTypeTilePreview';
import { appendKanbanFieldsToEntity, buildKanbanFields } from './kanbanFieldFactory';

/**
 * @file Inner part of the view designer. It has the live preview of the view and the
 * sidebar with its settings. While no view type is picked, the view type tiles show
 * instead of the preview. It holds the local edit state of the view, the start setup of
 * each view type (table, kanban, card list, list and detail) and the save modal.
 */

/**
 * Two-pane View Designer. Left = live preview of the runtime `<View>`,
 * right = sidebar with viewType selector + block-settings switches +
 * actions + metadata drilldown.
 *
 * Edits flow through local state into `editedView`, which feeds the
 * preview AND `ViewSync` (the single `view:update` push channel). On
 * a kanban viewType pick, `buildKanbanFields` allocates the two
 * `field:create` ops and appends the new fields into the entity copy
 * so the preview can resolve them without a real save.
 *
 * The whole canvas is wrapped in a private `viewDesignerScope`
 * DataContextProvider so design-time writes from the previewed view's
 * row clicks (already suppressed by `disableActions`) can't leak into
 * the outer page-navigation scope.
 */
export function ViewDesignerInner({
    view: loadedView,
    saveActions,
}: {
    view: IView;
    saveActions?: SaveAction[];
}) {
    const { pushChange } = useDesignerSave();
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const [chooserOpen, setChooserOpen] = useState(false);

    // ── Metadata edits (label / name / bundle / description) ──────────
    const [metadataEdits, setMetadataEdits] = useState<Partial<IView>>({});
    const handleMetadataChange = useCallback((next: IValues) => {
        setMetadataEdits({
            label: typeof next.label === 'string' ? next.label : undefined,
            name: typeof next.name === 'string' ? next.name : undefined,
            bundle: typeof next.bundle === 'string' ? next.bundle : undefined,
            description: typeof next.description === 'string' ? next.description : undefined,
        });
    }, []);

    // ── viewType / variant edits ──────────────────────────────────────
    const [variantEdits, setVariantEdits] = useState<{
        viewType?: IView['viewType'];
        entity?: IEntity;
    }>({});

    // ── Top-level actions edits ───────────────────────────────────────
    // `undefined` = no edit yet (fall back to `loadedView.actions`);
    // `[]` = user explicitly cleared the list. The `!== undefined`
    // check below preserves this distinction so a cleared list isn't
    // silently re-populated from the loaded view.
    const [actionsEdits, setActionsEdits] = useState<string[] | undefined>(undefined);

    // Always-appended default filter (JSON IFilter or ''). `undefined` = untouched.
    const [defaultFilterEdit, setDefaultFilterEdit] = useState<string | undefined>(undefined);
    // Author-defined reusable filters. `undefined` = untouched.
    const [predefinedFiltersEdit, setPredefinedFiltersEdit] = useState<ISavedViewFilter[] | undefined>(undefined);
    // Default sort (JSON IListSort or '') and default record limit.
    // `undefined` = untouched.
    const [defaultSortEdit, setDefaultSortEdit] = useState<string | undefined>(undefined);
    const [defaultLimitEdit, setDefaultLimitEdit] = useState<number | undefined | null>(undefined);
    // Default field-design (box framing). `undefined` = untouched, `null` =
    // explicitly set to "Default" (cleared → global default applies).
    const [defaultFieldDesignEdit, setDefaultFieldDesignEdit] = useState<FieldDesignMode | undefined | null>(undefined);

    const editedView = useMemo<IView>(() => {
        const base = loadedView;
        const out: IView = {
            ...base,
            ...metadataEdits,
        };
        if (variantEdits.viewType) out.viewType = variantEdits.viewType;
        if (variantEdits.entity) out.entity = variantEdits.entity;
        if (actionsEdits !== undefined) {
            out.actions = actionsEdits as unknown as IView['actions'];
        }
        // Cleared optional fields are sent as an empty value (`""` / `[]`), not
        // `undefined` — the latter is dropped by JSON, so the backend's
        // update-merge (schema.build with the loaded values as fallback) keeps
        // the old value. An empty value is a defined value that survives the
        // build merge; the `ensureView` migration deletes the yml key on empty.
        if (defaultFilterEdit !== undefined) {
            out.defaultFilter = defaultFilterEdit;
        }
        if (predefinedFiltersEdit !== undefined) {
            out.predefinedFilters = predefinedFiltersEdit;
        }
        if (defaultSortEdit !== undefined) {
            out.defaultSort = defaultSortEdit;
        }
        if (defaultLimitEdit !== undefined) {
            out.defaultLimit = defaultLimitEdit ?? undefined;
        }
        if (defaultFieldDesignEdit !== undefined) {
            out.defaultFieldDesign = defaultFieldDesignEdit ?? undefined;
        }
        return out;
    }, [loadedView, metadataEdits, variantEdits, actionsEdits, defaultFilterEdit, predefinedFiltersEdit, defaultSortEdit, defaultLimitEdit, defaultFieldDesignEdit]);

    // `viewType` is optional on freshly-created views — backend ships it
    // as `undefined` until the tile chooser writes a variant.
    const currentKind: ViewTypeKind | undefined = editedView.viewType?.table
        ? 'table'
        : editedView.viewType?.kanban
            ? 'kanban'
            : editedView.viewType?.cardList
                ? 'cardList'
                : editedView.viewType?.listDetail
                    ? 'listDetail'
                    : undefined;

    // Picking a viewType from the tile chooser. For kanban we always
    // create two new entity fields (enum + number) — power users can
    // edit the resulting yml if they need a different shape.
    const handleViewTypeSelect = useCallback((kind: ViewTypeKind) => {
        if (kind === currentKind) return;
        if (kind === 'table') {
            setVariantEdits({ viewType: { table: { columns: [], settings: {} } } });
            return;
        }
        if (kind === 'cardList') {
            // CardList allocates NO entity fields (unlike kanban): it renders
            // every item through a bound Display, so it only needs a display
            // pick + a column count, filled in via the sidebar. Cast through
            // unknown so the IView type accepts the in-flight shape with the
            // Display ref still empty.
            setVariantEdits({
                viewType: {
                    cardList: {
                        columnsCount: 4,
                        settings: {},
                    } as unknown as IView['viewType']['cardList'],
                },
            });
            return;
        }
        if (kind === 'listDetail') {
            // Like cardList, no entity fields: the list items render through a
            // Display and the pane through the detail action (or the entity's
            // default display), both picked in the sidebar. Cast through
            // unknown so the IView type accepts the in-flight shape with the
            // Display ref still empty.
            setVariantEdits({
                viewType: {
                    listDetail: {
                        settings: {},
                    } as unknown as IView['viewType']['listDetail'],
                },
            });
            return;
        }
        if (kind === 'kanban') {
            // Re-use any existing kanban-shaped fields on the entity
            // before allocating fresh ones. Two scenarios benefit:
            //   1. A prior save partially succeeded (field POST went
            //      through, view PUT failed) — the field exists on the
            //      server. Re-creating it would trigger
            //      `The Field <name> can not be created. The field
            //      already exists.`
            //   2. The user toggled kanban → table → kanban; the
            //      factory's tempHids would each save a duplicate.
            const seed = editedView.name || 'kanban';
            const columnsFieldName = `${seed}Column`;
            const weightFieldName = `${seed}Weight`;
            const entityFields = editedView.entity?.fields as undefined | Record<string, unknown>;
            const existingColumns = entityFields?.[columnsFieldName];
            const existingWeight = entityFields?.[weightFieldName];

            const factory = buildKanbanFields(editedView.entity, seed);
            const columnsField = (existingColumns && typeof existingColumns === 'object' && '_hid' in existingColumns
                ? existingColumns
                : factory.columnsField) as typeof factory.columnsField;
            const weightField = (existingWeight && typeof existingWeight === 'object' && '_hid' in existingWeight
                ? existingWeight
                : factory.weightField) as typeof factory.weightField;

            if (!existingColumns) {
                pushChange({
                    type: 'field',
                    op: { kind: 'create', tempHid: factory.columnsField._hid, data: factory.columnsField as unknown as IValues },
                });
            }
            if (!existingWeight) {
                pushChange({
                    type: 'field',
                    op: { kind: 'create', tempHid: factory.weightField._hid, data: factory.weightField as unknown as IValues },
                });
            }
            // Only mutate the entity copy when at least one field is
            // brand-new; otherwise the existing entity already has the
            // right shape.
            const newFieldAdded = !existingColumns || !existingWeight;
            // Hand the *resolved* fields (existing-or-factory) to the
            // appender — passing the raw factory would clobber an
            // existing real-hid field with a fresh tempHid one in the
            // partial-recovery path (scenario #1 above).
            const nextEntity = newFieldAdded
                ? appendKanbanFieldsToEntity(
                    editedView.entity,
                    columnsField as unknown as { name: string } & Record<string, unknown>,
                    weightField as unknown as { name: string } & Record<string, unknown>,
                )
                : editedView.entity;
            // Push an entity:update so the new fields actually land on
            // the entity's `fields` map server-side. Without this the
            // `field:create` POSTs succeed (the field documents are
            // persisted) but the entity yml never references them, so
            // a fresh fetch can't resolve the kanban column / weight
            // bindings. The save loop runs fields before entity (per
            // SAVE_ORDER), so by the time this op fires the tempHids
            // have been rotated to real hids and the entity.fields map
            // serialises clean hid strings via the `flatten:true` path
            // on `REFERENCES.entity`.
            if (newFieldAdded && editedView.entity?._hid) {
                pushChange({
                    type: 'entity',
                    op: {
                        kind: 'update',
                        hid: String(editedView.entity._hid),
                        data: nextEntity as unknown as IValues,
                    },
                });
            }
            setVariantEdits({
                viewType: {
                    kanban: {
                        columns: columnsField,
                        weight: weightField,
                        // cardDisplay + editForm are set later in the
                        // sidebar (KanbanBindingsEditor). Cast through unknown
                        // so the IView type doesn't reject the in-flight
                        // shape with the optional refs missing.
                    } as unknown as IView['viewType']['kanban'],
                },
                entity: nextEntity,
            });
        }
    }, [currentKind, editedView.entity, editedView.name, pushChange]);

    const handleSettingsChange = useCallback((next: IViewTableBlockSettings) => {
        setVariantEdits((prev) => {
            const vt = prev.viewType ?? editedView.viewType ?? {};
            const nextVT: IView['viewType'] = { ...vt };
            if (nextVT.table) nextVT.table = { ...nextVT.table, settings: next };
            if (nextVT.kanban) nextVT.kanban = { ...nextVT.kanban, settings: next };
            if (nextVT.cardList) nextVT.cardList = { ...nextVT.cardList, settings: next };
            if (nextVT.listDetail) nextVT.listDetail = { ...nextVT.listDetail, settings: next };
            return { ...prev, viewType: nextVT };
        });
    }, [editedView.viewType]);

    const handleActionsChange = useCallback((next: string[]) => {
        setActionsEdits(next);
    }, []);

    const handleDefaultFilterChange = useCallback((next: string) => {
        setDefaultFilterEdit(next);
    }, []);

    const handlePredefinedFiltersChange = useCallback((next: ISavedViewFilter[]) => {
        setPredefinedFiltersEdit(next);
    }, []);

    const handleDefaultSortChange = useCallback((next: string) => {
        setDefaultSortEdit(next);
    }, []);

    const handleDefaultLimitChange = useCallback((next: number | undefined) => {
        // null marks "explicitly cleared" so editedView drops the value, while
        // `undefined` would read as "untouched".
        setDefaultLimitEdit(next ?? null);
    }, []);

    const handleDefaultFieldDesignChange = useCallback((next: FieldDesignMode | undefined) => {
        // null = explicitly chose "Default" (clear); undefined reads as untouched.
        setDefaultFieldDesignEdit(next ?? null);
    }, []);

    /** Wholesale replacement of the view's `viewType`. Used by the
     *  ColumnsPanel drilldown so it can edit either the table columns or
     *  the kanban bindings without each editor reimplementing the
     *  variantEdits plumbing. */
    const handleViewTypeChange = useCallback((next: IView['viewType']) => {
        setVariantEdits((prev) => ({ ...prev, viewType: next }));
    }, []);

    const handleSaveSuccess = useCallback(() => {
        // Clear edits — `useConfiguration` invalidation triggers a reload
        // that re-populates the loaded view shape.
        setMetadataEdits({});
        setVariantEdits({});
        setActionsEdits(undefined);
        setDefaultFilterEdit(undefined);
        setPredefinedFiltersEdit(undefined);
        setDefaultSortEdit(undefined);
        setDefaultLimitEdit(undefined);
        queryClient.invalidateQueries({
            predicate: (q) => String(q.queryKey?.[0] ?? '') !== '/fields/types',
        });
    }, []);

    const viewHid = String(loadedView._hid);

    return (
        <DataContextProvider contextName="viewDesignerScope">
        <Section>
            <SectionHeader
                title={editedView.label || 'View Designer'}
                actions={
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <DesignerHistoryButtons />
                        <Button
                            size="small"
                            variant="contained"
                            startIcon={<SaveIcon />}
                            disabled={!hasChanges}
                            onClick={() => setSaveModalOpen(true)}
                            sx={{ ml: 1 }}
                        >
                            <T>Save</T>
                            {hasChanges && (
                                <Typography component="span" variant="caption" sx={{ ml: 0.5, opacity: 0.85 }}>
                                    ({pendingChanges.length})
                                </Typography>
                            )}
                        </Button>
                    </Box>
                }
            />
            <SectionContent>
                <ViewTypeChooser
                    open={chooserOpen}
                    onClose={() => setChooserOpen(false)}
                    current={currentKind}
                    onSelect={handleViewTypeSelect}
                />
                <DesignerSaveModal
                    open={saveModalOpen}
                    onClose={() => setSaveModalOpen(false)}
                    actions={saveActions}
                    onSuccess={handleSaveSuccess}
                />

                <Box sx={{ display: 'flex', height: '100%', m: -2 }}>
                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                        <SidebarRight
                            id="viewDesignerSidebar"
                            open={true}
                            sidebar={
                                <Box onMouseDown={(e) => e.stopPropagation()} sx={{ p: 1 }}>
                                    <ViewSidebar
                                        view={editedView}
                                        onChangeViewType={() => setChooserOpen(true)}
                                        onSettingsChange={handleSettingsChange}
                                        onActionsChange={handleActionsChange}
                                        onDefaultFilterChange={handleDefaultFilterChange}
                                        onPredefinedFiltersChange={handlePredefinedFiltersChange}
                                        onDefaultSortChange={handleDefaultSortChange}
                                        onDefaultLimitChange={handleDefaultLimitChange}
                                        onDefaultFieldDesignChange={handleDefaultFieldDesignChange}
                                        onViewTypeChange={handleViewTypeChange}
                                        metadata={{
                                            label: editedView.label,
                                            name: editedView.name,
                                            bundle: editedView.bundle,
                                            description: editedView.description,
                                        }}
                                        onMetadataChange={handleMetadataChange}
                                    />
                                </Box>
                            }
                        >
                            <Box sx={{ flexGrow: 1, overflow: 'auto', height: '100%', p: 2 }}>
                                {currentKind
                                    /* `key` re-mounts the preview on a viewType
                                        switch so the ViewProvider's one-shot
                                        init runs against the new shape. */
                                    ? <ViewPreview key={currentKind} view={editedView} />
                                    : <ViewTypeTileGrid onSelect={handleViewTypeSelect} />}
                            </Box>
                        </SidebarRight>
                    </Box>
                </Box>
            </SectionContent>
        </Section>
        <ViewSync view={editedView} loadedView={loadedView} viewHid={viewHid} />
        </DataContextProvider>
    );
}
