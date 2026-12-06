import type { IEntity, IField, IForm, ILayout, ILayoutConfiguration, ISchema, IValues, LabelPlacement } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import useConfiguration from '../../../../utils/useConfiguration';
import { useChange, useDesignerSave } from '../_shared/save/DesignerSave';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { useHistory } from '../_shared/history/HistoryProvider';
import { type FieldTypes } from '../../fields/fieldsEmptyData';
import { createNewSubField } from '../_shared/save/subFieldFactory';
import { collectTempCreatesToCancel } from '../_shared/save/cancelTempCreates';
import { newTempHid } from '../_shared/save/references';
import { useSelection } from '../_shared/SelectionContext';
import LayoutDesigner from '../_shared/layout/LayoutDesigner';
import ElementPlacer, { type ElementPlacerAction } from '../_shared/layout/ElementPlacer';
import { LayoutEntityProvider } from '../_shared/layout/LayoutEntityContext';
import { FieldChip } from '../_shared/field/FieldChip';
import { FormDesignerEditor } from './FormDesignerEditor';
import { FormSync } from './FormSync';
import { EntityFieldsSync } from './EntityFieldsSync';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';
import {
    embeddedLayoutPlacementElement,
    fieldPlacementElement,
    placedFieldHid,
    placedEmbeddedHid,
    placementOverridesFromSlot,
    placementSeedSlotKeys,
        type EmbeddedLayout,
    type PlacedField,
} from '../_shared/layout/placedField';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';
import { forkSidebarRail } from '../_shared/layout/forkSidebarRail';
import { normalizeLayoutRoot } from '../_shared/layout/normalizeLayoutRoot';
import { newPlacementId, newPlacementItemHid } from '../_shared/layout/placementId';
import { emptyStandaloneElement, isStandaloneKind } from '../_shared/layout/standaloneElements';
import { DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID } from '../_shared/layout/DocumentLayoutPreview';
import { DesignerModeBoundary } from '../_shared/state/designerMode.atom';
import { DataContextProvider, useDataContextClear, useDataContextSet } from '../../../../app/dataContext/DataContext';
import { HostContextPublisher } from '../../../../app/dataContext/HostContextPublisher';
import { FieldPresentationProvider, toLabelPlacement } from '../../../../components/fields/fieldPresentation';

/**
 * @file The form designer's inner shell (LayoutEntityProvider also gives the live entity fields,
 * the record the pills of a prefix or suffix offer): loads the form, seeds its placements (with their stable
 * id and every per-placement override), wires the palette-drop handler (a new placement gets its
 * stable id there) and mounts the layout designer with the
 * form editor. Form-level metadata edits (incl. the presentation defaults) are held here and
 * merged into the form FormSync pushes; an emptied description is saved as null.
 */

/** Form-level metadata edits. A cleared presentation default is sent as null: the settings form
 *  omits an empty value, and an omitted key would keep the stored one. */
type FormMetadataEdits = Omit<Partial<IForm>, 'description' | 'defaultLabelPlacement'> & {
    description?: string | null;
    defaultLabelPlacement?: LabelPlacement | null;
};

/** History module id for the layout-choice state. Distinct from
 *  LayoutDesigner's and ElementPlacer's modules so a Switch entry doesn't
 *  collide with their internal edit entries in the shared past/future stack. */
const LAYOUT_CHOICE_MODULE_ID = 'formDesigner.layoutChoice';

/**
 * Loads form-derived data, builds initial placements, wires the custom
 * palette-drop handler that distinguishes existing-field / new-field /
 * embedded-layout drops, and mounts the LayoutDesigner + ElementPlacer
 * stack with FormDesignerEditor as the editor UI.
 */
export function FormDesignerInner({
    form, saveActions, hideSave,
}: {
    form: IForm;
    saveActions?: SaveAction[];
    /** Suppress the editor's own save UI (embedded sessions — the host owns
     *  the apply/cancel lifecycle, nothing persists through this designer). */
    hideSave?: boolean;
}) {
    const { pushChange, getChanges } = useDesignerSave();
    const { setSelection } = useSelection();
    const history = useHistory();

    // Form-level metadata edits (label / name / bundle / description) made
    // through `FormSettingsSidebar`. Held here so the merged result can be
    // passed to `FormSync`, which owns the single push channel for the
    // form hid — pushing metadata from a second site would clobber the
    // sync's `form:update` (latest-update-wins).
    const [metadataEdits, setMetadataEdits] = useState<FormMetadataEdits>({});
    // Header-title / header-action edits. `undefined` = untouched (fall back
    // to the loaded form); a value = explicit edit. Header-action menu refs
    // are always carried as bare hids so `FormSync` pushes clean references
    // (the backend `actions` field is a multiple-of-Menu-reference).
    const [headerTitleEdit, setHeaderTitleEdit] = useState<string | undefined>(undefined);
    const [actionsEdits, setActionsEdits] = useState<string[] | undefined>(undefined);
    const [actionLayoutEdits, setActionLayoutEdits] = useState<string[] | undefined>(undefined);

    const editedForm = useMemo<IForm>(() => {
        const out = { ...form, ...metadataEdits } as IForm;
        // Always normalise actions to hids so the pushed snapshot carries
        // plain references, never the depth-1-populated Menu objects.
        out.actions = (actionsEdits ?? extractActionHids(form.actions)) as unknown as IForm['actions'];
        if (headerTitleEdit !== undefined) out.headerTitle = headerTitleEdit;
        const layout = actionLayoutEdits ?? form.actionLayout;
        if (layout !== undefined) out.actionLayout = layout;
        return out;
    }, [form, metadataEdits, headerTitleEdit, actionsEdits, actionLayoutEdits]);

    const handleMetadataChange = useCallback((next: IValues) => {
        setMetadataEdits({
            label: typeof next.label === 'string' ? next.label : undefined,
            name: typeof next.name === 'string' ? next.name : undefined,
            bundle: typeof next.bundle === 'string' ? next.bundle : undefined,
            // An emptied description goes out as null, so the save takes it out of the yml.
            description: typeof next.description === 'string' && next.description !== '' ? next.description : null,
            // Absent = cleared → null, so the clear reaches the stored form.
            defaultLabelPlacement: toLabelPlacement(next.defaultLabelPlacement) ?? null,
        });
    }, []);
    const handleHeaderTitleChange = useCallback((next: string) => setHeaderTitleEdit(next), []);
    const handleActionsChange = useCallback((next: string[]) => setActionsEdits(next), []);
    const handleActionLayoutChange = useCallback((next: string[]) => setActionLayoutEdits(next), []);

    const headerTitleValue = headerTitleEdit ?? (typeof form.headerTitle === 'string' ? form.headerTitle : '');
    const actionHids = actionsEdits ?? extractActionHids(form.actions);
    const actionLayoutValue = actionLayoutEdits ?? (form.actionLayout ?? []);

    const mainConfig = useMemo<ILayoutConfiguration | undefined>(() => {
        return form.layouts?.[0];
    }, [form.layouts]);

    const mainLayout = mainConfig?.layout;

    // All layouts — used for the LayoutChooser modal (templates filtered
    // client-side via `template === true`).
    const layoutsQuery = useConfiguration<ILayout[]>('/layouts');
    const allLayouts = useMemo<ILayout[]>(() => layoutsQuery.data ?? [], [layoutsQuery.data]);
    const templates = useMemo<ILayout[]>(() => allLayouts.filter((l) => l.template), [allLayouts]);

    // Currently displayed layout — initialized from the form's main layout
    // and swappable via the LayoutChooser. Changing it remounts LayoutDesigner
    // (its `key` is keyed off `hid`), and ElementPlacer remaps slot
    // assignments to the new slot ids automatically (REMAP_SLOTS).
    const [chosenLayout, setChosenLayout] = useState<ILayout | undefined>(mainLayout);
    // A freshly-created form has no layouts yet — without seeding the
    // designer would render the empty "Form has no main layout to edit"
    // fallback. Auto-pick the One Column template once `/layouts` resolves
    // so the user lands on a workable canvas. FormSync then emits a
    // `form:update` ChangeOp tying the form to this layout on the next save.
    useEffect(() => {
        if (chosenLayout) return;
        if (mainLayout) return;
        if (templates.length === 0) return;
        const fallback = templates.find((t) => String(t._hid) === DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID)
            ?? templates[0];
        if (fallback) setChosenLayout(fallback);
    }, [chosenLayout, mainLayout, templates]);
    const chosenLayoutHid = chosenLayout?._hid ? String(chosenLayout._hid) : undefined;
    const chosenIsTemplate = !!chosenLayout?.template;

    // History wiring for layout choice. The setter is what `undo`/`redo`
    // calls to restore a previous/next layout — bypasses the wrapped setter
    // (no recursive push). The wrapped setter pushes the snapshot then
    // applies. `chosenLayoutRef` lets the wrapped setter read the latest
    // value without re-creating the callback on every chosenLayout change.
    const chosenLayoutRef = useRef(chosenLayout);
    chosenLayoutRef.current = chosenLayout;
    useEffect(() => {
        return history.registerSetter(LAYOUT_CHOICE_MODULE_ID, (incoming) => {
            setChosenLayout(incoming as ILayout | undefined);
        });
    }, [history]);
    const setChosenLayoutWithHistory = useCallback((next: ILayout | undefined) => {
        const prev = chosenLayoutRef.current;
        if (prev === next) return;
        history.push({
            moduleId: LAYOUT_CHOICE_MODULE_ID,
            prevState: prev,
            nextState: next,
            label: next?.label ? `Switch to layout "${next.label}"` : 'Switch layout',
        });
        setChosenLayout(next);
    }, [history]);

    /**
     * Custom-layout pick from the chooser. When the form already owns a
     * non-template main layout, just switch back to it. Otherwise fork the
     * currently-shown template's root into a fresh editable layout doc and
     * push it as a `layout:create` ChangeOp — FormSync then ties the form
     * to the new layout on save. Without this fork, "Custom" on a new form
     * (or on a form referencing a template) would just reset chosenLayout
     * to `mainLayout` (undefined), the auto-seed effect would re-template
     * it, and the structural palette in the Layout tab would stay locked.
     */
    const handleSelectCustom = useCallback(() => {
        // Already on a custom layout (template !== true) — nothing to do.
        if (chosenLayoutRef.current && !chosenLayoutRef.current.template) return;
        // Form has its own saved custom layout — switch back to it.
        if (mainLayout && !mainLayout.template) {
            setChosenLayoutWithHistory(mainLayout);
            return;
        }
        // Fork the current template (or empty fallback) into a new layout doc.
        // Normalize the seed so every region carries `elements: []` — the
        // backend schema requires it (create-mode validation rejects layouts
        // with a region missing the key on reload).
        const seedRoot = normalizeLayoutRoot(
            chosenLayoutRef.current?.root
                ?? { id: 'root', layout: 'stack', gap: 'md', elements: [{ slot: { id: 'main' } }] },
        );
        const tempHid = newTempHid('layout');
        const customLayout = {
            _hid: tempHid,
            type: 'layout' as const,
            bundle: form.bundle,
            name: `${form.name}Layout`,
            label: `${form.label} Layout`,
            root: seedRoot,
            // An own layout of a record page starts with the sidebar rail switched on: the
            // template's rail, or the default one (activity section).
            sidebarRail: forkSidebarRail(chosenLayoutRef.current?.sidebarRail, seedRoot, true),
            template: false,
        } as unknown as ILayout;
        pushChange({
            type: 'layout',
            op: { kind: 'create', tempHid, data: customLayout as unknown as IValues },
        });
        setChosenLayoutWithHistory(customLayout);
    }, [mainLayout, setChosenLayoutWithHistory, form.bundle, form.name, form.label, pushChange]);

    // Entity fields keyed by hid for lookup. Drives both the palette and the
    // initial placement seed.
    const fieldsByHid = useMemo<Record<string, IField>>(() => {
        const out: Record<string, IField> = {};
        const fields = (form.entity?.fields ?? {}) as ISchema;
        for (const field of Object.values(fields)) {
            if (!field || typeof field !== 'object') continue;
            const fHid = String((field as IField)._hid ?? '');
            if (fHid) out[fHid] = field as IField;
        }
        return out;
    }, [form.entity?.fields]);

    const entityFields = useMemo<IField[]>(() => Object.values(fieldsByHid), [fieldsByHid]);

    // Embedded layouts (app / custom URL drop-ins) — resolved from
    // `/layouts/embedded`. Identified later in the layout via `LayoutEmbedded.*`
    // hid prefix; FieldChip renders these specially.
    const embeddedQuery = useConfiguration<EmbeddedLayout[]>('/layouts/embedded');
    const embeddedItems = useMemo<EmbeddedLayout[]>(() => embeddedQuery.data ?? [], [embeddedQuery.data]);
    const embeddedByHid = useMemo<Record<string, EmbeddedLayout>>(() => {
        const out: Record<string, EmbeddedLayout> = {};
        for (const e of embeddedItems) {
            out[String(e._hid)] = e;
        }
        return out;
    }, [embeddedItems]);

    // Live entity — overlay any pending DesignerSave update so name-collision
    // checks for new fields see freshly-added field names this session.
    const entityHid = String(form.entity._hid);
    const entityChange = useChange('entity', entityHid);
    const liveEntityFields = useMemo<ISchema>(() => {
        if (entityChange?.kind === 'update') {
            const data = entityChange.data as IEntity;
            return (data.fields ?? {}) as ISchema;
        }
        return (form.entity.fields ?? {}) as ISchema;
    }, [entityChange, form.entity.fields]);

    // Entity-fields auto-sync moved into `<EntityFieldsSync>` (mounted
    // inside ElementPlacer below) so it can read placer state and filter
    // out sub-field creates that originate from a nested designer (e.g.
    // DocumentLayoutPreview pushes `field:create` for sub-fields too — those
    // must NOT land in `entity.fields`, only top-level placements do).

    // Custom palette-drop handler. Three branches:
    //  - Embedded layout: place by real hid, no creates.
    //  - New field (`isNew`): create field + entity update + place + select.
    //  - Existing field: default placement from the activeData payload.
    const handlePaletteDrop = useCallback((
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction) => void,
    ) => {
        if (activeData.isEmbedded) {
            const embeddedHid = String(activeData.embeddedHid ?? '');
            if (!embeddedHid) return;
            const placedId = newPlacementId();
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    itemHid: newPlacementItemHid(),
                    element: embeddedLayoutPlacementElement(embeddedHid),
                    label: activeData.label as string | undefined,
                },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            return;
        }

        // Standalone layout element (text / display / view). The palette drag
        // carries `layoutElementKind`; we drop a placement with an empty
        // initial element block and select it, so the right-sidebar settings
        // open for the first configuration. No field-create / entity-update —
        // these variants don't live in `entity.fields`.
        const layoutKind = activeData.layoutElementKind;
        if (isStandaloneKind(layoutKind)) {
            const placedId = newPlacementId();
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    itemHid: newPlacementItemHid(),
                    element: emptyStandaloneElement(layoutKind),
                },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            setSelection({ placementId: placedId });
            return;
        }

        if (activeData.isNew) {
            const made = createNewSubField(
                activeData.fieldType as FieldTypes,
                form.bundle,
                new Set(Object.keys(liveEntityFields)),
            );
            if (!made) return;
            const { tempHid, data: newField, extraChanges } = made;

            // 1. Push companion creates first (e.g. `items` of a new
            //    FieldMultiple) so DesignerSave's topo-sort can save them
            //    before the parent which references them by tempHid.
            for (const extra of extraChanges) pushChange(extra);

            // 2. Push the new field document. The entity-fields auto-sync
            //    effect picks this up and updates the entity reference under
            //    the field's current name (so subsequent renames re-key it).
            pushChange({
                type: 'field',
                op: { kind: 'create', tempHid, data: newField as unknown as IValues },
            });

            // 2. Place on the layout slot.
            const placedId = newPlacementId();
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    itemHid: newPlacementItemHid(),
                    element: fieldPlacementElement(tempHid),
                    fieldName: newField.name,
                    label: newField.label,
                },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });

            // 3. Open FieldEdit so the user can configure the new field.
            //    Include the placement id so the FieldEdit sidebar shows
            //    the "Widget for this placement" chooser straight away;
            //    without it, the chooser only appears after the user
            //    deselects and re-selects the placement.
            setSelection({ fieldHid: tempHid, placementId: placedId });
            return;
        }

        // Existing field — default placement. The entity-fields sync runs as
        // a side effect (EntityFieldsSync) and ensures `entity.fields` is
        // keyed by every placed field's name, including cross-entity reuses
        // dropped via advanced mode. We just attach `fieldName` to the
        // placement so the sync has it without needing a separate lookup.
        const id = newPlacementId();
        const droppedHid = typeof activeData.fieldHid === 'string' ? activeData.fieldHid : '';
        if (!droppedHid) return;
        const droppedFieldName = typeof activeData.fieldName === 'string' ? activeData.fieldName : undefined;
        const droppedLabel = typeof activeData.label === 'string' ? activeData.label : undefined;
        dispatch({
            type: 'PLACED_SET',
            element: {
                id,
                itemHid: newPlacementItemHid(),
                element: fieldPlacementElement(droppedHid),
                ...(droppedFieldName ? { fieldName: droppedFieldName } : {}),
                ...(droppedLabel ? { label: droppedLabel } : {}),
            },
        } as ElementPlacerAction);
        dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: id, index });
    }, [form.bundle, form.entity, entityHid, entityChange, liveEntityFields, pushChange, setSelection]);

    // Seed placed elements + slot assignments from the form's saved layout.
    // Live form change-set carries the current placements (FormSync keeps it
    // in sync). Seeding the placer from it — not only the saved
    // form.layouts — means a brand-new form's in-session placements survive
    // the layout-switch remount: they never exist in the saved layout, so a
    // saved-only seed would re-mount the placer empty and wipe them.
    const liveFormChange = useChange('form', String(form._hid));

    // Each slot mapping becomes one PlacedField; multiple slots referencing
    // the same field create independent placements.
    const { initialElements, initialSlotAssignments, initialVisibilityGroups } = useMemo(() => {
        const elements: PlacedField[] = [];
        const assignments: Record<string, string[]> = {};
        const liveLayoutEntry = liveFormChange?.kind === 'update'
            ? (liveFormChange.data as IForm).layouts?.[0]
            : undefined;
        const slots = liveLayoutEntry?.slots ?? mainConfig?.slots;
        // Structural visibility groups travel with the layout config (consumer-side).
        const visibilityGroups = liveLayoutEntry?.visibilityGroups ?? mainConfig?.visibilityGroups;
        if (!slots) return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };

        // A placement inside a placed card goes under the card's inner slot.
        const seedKeys = placementSeedSlotKeys(slots);
        for (const [index, slot] of slots.entries()) {
            // Normalize depth-1-populated `*Reference` values back to bare hid
            // strings so the placer carries the same wire shape FormSync emits.
            const normalized = normalizeSlotElementRefs(slot.element);
            const kind = getSlotElementKind(normalized);
            if (!kind) continue;

            // Resolve label / fieldName for field & embedded variants from the
            // entity's populated info. Other variants render their own label
            // out of their payload.
            const fieldHid = normalized.field?.fieldReference as string | undefined;
            const embeddedHid = normalized.embeddedLayout?.embeddedReference as string | undefined;
            const field = fieldHid ? fieldsByHid[fieldHid] : undefined;
            const embedded = embeddedHid ? embeddedByHid[embeddedHid] : undefined;

            // Carry the saved per-placement overrides — `widget`, the read widget
            // `displayWidget`, `labelPlacement` and the visibility
            // `condition` — so the designer round-trip doesn't drop them.
            // FormSync writes them back through the mirrored wire builder.
            const id = newPlacementId();
            elements.push({
                id,
                element: normalized,
                ...(field?.name ? { fieldName: field.name } : {}),
                label: field?.label ?? embedded?.label,
                ...placementOverridesFromSlot(slot),
            });
            (assignments[seedKeys[index]] ??= []).push(id);
        }
        return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };
    }, [liveFormChange, mainConfig, fieldsByHid, embeddedByHid]);

    if (!chosenLayout) {
        return (
            <Box sx={{ p: 4 }}>
                <Text variant="body2" color="muted">
                    Form has no main layout to edit.
                </Text>
            </Box>
        );
    }

    return (
        <DesignerModeBoundary mode="input">
        <DataContextProvider contextName="formDesignerScope">
        <FormDesignerScopePublisher entityFields={liveEntityFields} />
        <HostContextPublisher contextSchema={editedForm.contextSchema} />
        <LayoutEntityProvider value={{ entityHid, fields: liveEntityFields }}>
        <LayoutDesigner hid={chosenLayoutHid} data={chosenLayout} editable={!chosenIsTemplate}>
            <ElementPlacer<PlacedField>
                initialElements={initialElements}
                initialSlotAssignments={initialSlotAssignments}
                initialVisibilityGroups={initialVisibilityGroups}
                renderElement={(el) => {
                    const fHid = placedFieldHid(el);
                    const eHid = placedEmbeddedHid(el);
                    // Placement presentation override on top of the slot and the
                    // form's host boundary (opened by the editor), as at runtime.
                    return (
                        <FieldPresentationProvider labelPlacement={el.labelPlacement}>
                            <FieldChip
                                placement={el}
                                field={fHid ? fieldsByHid[fHid] : undefined}
                                embedded={eHid ? embeddedByHid[eHid] : undefined}
                            />
                        </FieldPresentationProvider>
                    );
                }}
                onPaletteDrop={handlePaletteDrop}
                onPlacedDelete={(element) => {
                    // Cancel a *new* field's create (and any embedded
                    // sub-resource creates) when the placement is dropped on
                    // the delete-zone. Existing (real-hid) fields aren't
                    // touched — `collectTempCreatesToCancel` no-ops on them.
                    // Only `field` variants can carry a tempHid create here.
                    const fHid = placedFieldHid(element);
                    if (!fHid) return;
                    const toCancel = collectTempCreatesToCancel('field', fHid, getChanges());
                    for (const { type, hid } of toCancel) {
                        pushChange({ type, op: { kind: 'delete', hid } });
                    }
                }}
            >
                <FormSync
                    form={editedForm}
                    loadedForm={form}
                    formHid={String(form._hid)}
                    entityHid={entityHid}
                    chosenLayoutHid={chosenLayoutHid}
                />
                <EntityFieldsSync
                    form={editedForm}
                    entityHid={entityHid}
                />
                <FormDesignerEditor
                    entityFields={entityFields}
                    bundle={editedForm.bundle}
                    entityName={form.entity?.name ? String(form.entity.name) : undefined}
                    entityBundle={form.entity?.bundle ? String(form.entity.bundle) : undefined}
                    formLabel={editedForm.label}
                    embeddedItems={embeddedItems}
                    templates={templates}
                    currentTemplateHid={chosenIsTemplate ? chosenLayoutHid : undefined}
                    onSelectTemplate={(template) => setChosenLayoutWithHistory(template)}
                    onSelectCustom={handleSelectCustom}
                    onTempHidsResolved={(tempToReal) => {
                        // Map a forked custom layout's temp hid → real so the next
                        // save UPDATEs the persisted layout, not a stale temp id.
                        setChosenLayout((prev) => {
                            const real = prev?._hid ? tempToReal.get(String(prev._hid)) : undefined;
                            return real ? { ...prev!, _hid: real } : prev;
                        });
                    }}
                    saveActions={saveActions}
                    hideSave={hideSave}
                    formMetadata={{
                        label: editedForm.label,
                        name: editedForm.name,
                        bundle: editedForm.bundle,
                        description: editedForm.description,
                        defaultLabelPlacement: toLabelPlacement(editedForm.defaultLabelPlacement),
                    }}
                    onMetadataChange={handleMetadataChange}
                    formHid={String(form._hid)}
                    entityHid={entityHid}
                    headerTitle={headerTitleValue}
                    onHeaderTitleChange={handleHeaderTitleChange}
                    actions={actionHids}
                    actionLayout={actionLayoutValue}
                    onActionsChange={handleActionsChange}
                    onActionLayoutChange={handleActionLayoutChange}
                />
            </ElementPlacer>
        </LayoutDesigner>
        </LayoutEntityProvider>
        </DataContextProvider>
        </DesignerModeBoundary>
    );
}

/**
 * Publishes the designer-time `formValues` key into the surrounding
 * `formDesignerScope` DataContext instance. Schema-only (empty values) so
 * the data-input pill picker inside layout-element settings can offer
 * `formValues:/<field>` paths without waiting for runtime values.
 *
 * Sits inside `<DataContextProvider contextName="formDesignerScope">` so
 * its writes land on the inner instance and don't leak into the outer
 * page-navigation context.
 */
function FormDesignerScopePublisher({ entityFields }: { entityFields: ISchema }) {
    const [setFormValuesContext] = useDataContextSet("formValues");
    const clearFormValuesContext = useDataContextClear("formValues");
    useEffect(() => {
        setFormValuesContext({} as IValues, entityFields);
        return () => { queueMicrotask(clearFormValuesContext); };
    }, [entityFields]); // eslint-disable-line react-hooks/exhaustive-deps
    return null;
}
