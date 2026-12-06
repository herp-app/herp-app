import type { IDisplay, IField, ILayout, ILayoutConfiguration, ISchema, IValues, LabelPlacement } from 'herp-types';
import { Text } from "herp-ui";
import { Box } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { get } from 'lodash';
import useConfiguration from '../../../../utils/useConfiguration';
import useBundleDirectory from '../../../../utils/useBundleDirectory';
import { entityContentTypeOf } from '../../../../utils/bundleDirectory';
import { useHistory } from '../_shared/history/HistoryProvider';
import LayoutDesigner from '../_shared/layout/LayoutDesigner';
import ElementPlacer, { type ElementPlacerAction } from '../_shared/layout/ElementPlacer';
import { LayoutEntityProvider } from '../_shared/layout/LayoutEntityContext';
import type { SaveAction } from '../_shared/save/DesignerSaveModal';
import { useDesignerSave, useChange } from '../_shared/save/DesignerSave';
import { newTempHid } from '../_shared/save/references';
import { FieldChip } from '../_shared/field/FieldChip';
import {
    fieldPlacementElement,
    placedFieldHid,
    placementOverridesFromSlot,
    placementSeedSlotKeys,
        type PlacedField,
} from '../_shared/layout/placedField';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../components/layout/elementUtils';
import { forkSidebarRail } from '../_shared/layout/forkSidebarRail';
import { normalizeLayoutRoot } from '../_shared/layout/normalizeLayoutRoot';
import { newPlacementId, newPlacementItemHid } from '../_shared/layout/placementId';
import { emptyStandaloneElement, isStandaloneKind } from '../_shared/layout/standaloneElements';
import { DisplayDesignerEditor } from './DisplayDesignerEditor';
import { DisplaySync } from './DisplaySync';
import { extractActionHids } from '../views/viewSidebar/extractActionHids';
import { useDisplayPreview } from './DisplayPreviewContext';
import { DataContextProvider, useDataContextClear, useDataContextSet } from '../../../../app/dataContext/DataContext';
import { HostContextPublisher } from '../../../../app/dataContext/HostContextPublisher';
import { DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID } from '../_shared/layout/DocumentLayoutPreview';
import { DesignerModeBoundary } from '../_shared/state/designerMode.atom';
import { FieldPresentationProvider, toLabelPlacement } from '../../../../components/fields/fieldPresentation';

/**
 * @file The display designer's inner shell: loads the display, builds its placements (each with
 * its stable id; a new one gets it on the drop) and mounts
 * the layout designer with the display editor, plus the designer data scope its pills read. The
 * `contentId` of that scope is typed with the entity's content type, built from the bundle name.
 * Display-level metadata edits (incl. the presentation defaults and `hideEmptyFields`) are held
 * here and merged into the display DisplaySync pushes.
 */

/** Display-level metadata edits. A cleared presentation default is sent as null (an omitted key
 *  would keep the stored value), `hideEmptyFields` as true/false (the service normalises false). */
type DisplayMetadataEdits = Omit<Partial<IDisplay>, 'description' | 'defaultLabelPlacement'> & {
    description?: string | null;
    defaultLabelPlacement?: LabelPlacement | null;
};


const LAYOUT_CHOICE_MODULE_ID = 'displayDesigner.layoutChoice';

/**
 * Loads display-derived data, builds initial placements from the display's
 * saved layout, and mounts the LayoutDesigner + ElementPlacer stack with
 * DisplayDesignerEditor as the editor UI. Mirrors `FormDesignerInner` but
 * for displays (no field-create palette).
 *
 * Per-placement widget overrides are intentionally not supported in v1 —
 * the right-sidebar `FieldEdit` lets the user adjust the field's
 * `defaultDisplayWidget`, which is shared across placements.
 */
export function DisplayDesignerInner({
    display, saveActions,
}: {
    display: IDisplay;
    saveActions?: SaveAction[];
}) {
    const history = useHistory();
    const { pushChange } = useDesignerSave();

    // Display-level metadata edits — held here so the merged result feeds
    // both `DisplaySync` (single `display:update` push channel) and the
    // `DisplayDesignerEditor` UI (live label in section header).
    const [metadataEdits, setMetadataEdits] = useState<DisplayMetadataEdits>({});
    // Header-title / header-action edits — see FormDesignerInner. Action menu
    // refs are kept as bare hids so DisplaySync pushes clean references.
    const [headerTitleEdit, setHeaderTitleEdit] = useState<string | undefined>(undefined);
    const [actionsEdits, setActionsEdits] = useState<string[] | undefined>(undefined);

    const editedDisplay = useMemo<IDisplay>(() => {
        const out = { ...display, ...metadataEdits } as IDisplay;
        out.actions = (actionsEdits ?? extractActionHids(display.actions)) as unknown as IDisplay['actions'];
        if (headerTitleEdit !== undefined) out.headerTitle = headerTitleEdit;
        return out;
    }, [display, metadataEdits, headerTitleEdit, actionsEdits]);

    const handleMetadataChange = useCallback((next: IValues) => {
        setMetadataEdits({
            label: typeof next.label === 'string' ? next.label : undefined,
            name: typeof next.name === 'string' ? next.name : undefined,
            bundle: typeof next.bundle === 'string' ? next.bundle : undefined,
            // An emptied description goes out as null, so the save takes it out of the yml.
            description: typeof next.description === 'string' && next.description !== '' ? next.description : null,
            // Presentation default: the settings form omits an empty value, so
            // absent = cleared → null (an omitted key would keep the stored one).
            defaultLabelPlacement: toLabelPlacement(next.defaultLabelPlacement) ?? null,
            // Opt-in flag, sent as true/false; the service stores false as absent.
            hideEmptyFields: next.hideEmptyFields === true,
        });
    }, []);
    const handleHeaderTitleChange = useCallback((next: string) => setHeaderTitleEdit(next), []);
    const handleActionsChange = useCallback((next: string[]) => setActionsEdits(next), []);

    const headerTitleValue = headerTitleEdit ?? (typeof display.headerTitle === 'string' ? display.headerTitle : '');
    const actionHids = actionsEdits ?? extractActionHids(display.actions);

    const mainConfig = useMemo<ILayoutConfiguration | undefined>(() => {
        return display.layouts?.[0];
    }, [display.layouts]);

    const mainLayout = useMemo<ILayout | undefined>(() => {
        const raw = mainConfig?.layout;
        if (!raw) return undefined;
        if (typeof raw === 'string') return undefined;
        return raw as ILayout;
    }, [mainConfig]);
    const mainLayoutHidFromString = typeof mainConfig?.layout === 'string'
        ? (mainConfig.layout as unknown as string)
        : undefined;

    const layoutsQuery = useConfiguration<ILayout[]>('/layouts');
    const allLayouts = useMemo<ILayout[]>(() => layoutsQuery.data ?? [], [layoutsQuery.data]);
    const templates = useMemo<ILayout[]>(() => allLayouts.filter((l) => l.template), [allLayouts]);

    const initialLayout = useMemo<ILayout | undefined>(() => {
        if (mainLayout) return mainLayout;
        if (mainLayoutHidFromString) {
            return allLayouts.find((l) => String(l._hid) === mainLayoutHidFromString);
        }
        return undefined;
    }, [mainLayout, mainLayoutHidFromString, allLayouts]);

    const [chosenLayout, setChosenLayout] = useState<ILayout | undefined>(initialLayout);
    useEffect(() => {
        if (chosenLayout) return;
        if (initialLayout) {
            setChosenLayout(initialLayout);
            return;
        }
        // No initial layout (newly-created display) — fall back to the One
        // Column template so the canvas isn't stuck on the empty-layout
        // notice. DisplaySync then ties the display to this layout on save.
        if (templates.length === 0) return;
        const fallback = templates.find((t) => String(t._hid) === DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID)
            ?? templates[0];
        if (fallback) setChosenLayout(fallback);
    }, [chosenLayout, initialLayout, templates]);

    const chosenLayoutHid = chosenLayout?._hid ? String(chosenLayout._hid) : undefined;
    const chosenIsTemplate = !!chosenLayout?.template;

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

    /** Custom-layout pick — mirrors FormDesignerInner.handleSelectCustom.
     *  Forks the current template's root into a fresh editable layout doc
     *  via `layout:create` ChangeOp so the structural palette unlocks. */
    const handleSelectCustom = useCallback(() => {
        if (chosenLayoutRef.current && !chosenLayoutRef.current.template) return;
        if (initialLayout && !initialLayout.template) {
            setChosenLayoutWithHistory(initialLayout);
            return;
        }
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
            bundle: display.bundle,
            name: `${display.name}Layout`,
            label: `${display.label} Layout`,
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
    }, [initialLayout, setChosenLayoutWithHistory, display.bundle, display.name, display.label, pushChange]);

    const fieldsByHid = useMemo<Record<string, IField>>(() => {
        const out: Record<string, IField> = {};
        const fields = (display.entity?.fields ?? {}) as ISchema;
        for (const field of Object.values(fields)) {
            if (!field || typeof field !== 'object') continue;
            const fHid = String((field as IField)._hid ?? '');
            if (fHid) out[fHid] = field as IField;
        }
        return out;
    }, [display.entity?.fields]);

    const entityFields = useMemo<IField[]>(() => Object.values(fieldsByHid), [fieldsByHid]);
    const entityHid = String(display.entity._hid);

    // Preview context: in `preview` mode FieldChip renders the real display
    // widget with the picked content's value flowing in; in `structure` mode
    // (default) it shows a compact label · name · type chip. Without a picked
    // content the canvas falls back to structure even in preview mode.
    const { mode: previewMode, contentId: previewContentId, values: previewValues } = useDisplayPreview();
    const renderAsPreview = previewMode === 'preview' && !!previewValues;
    // Build a hid → schema-key lookup so we can read the value by the same
    // key the runtime renderer uses (entity.fields is keyed by schema-name).
    const schemaKeyByHid = useMemo<Record<string, string>>(() => {
        const out: Record<string, string> = {};
        const fields = (display.entity?.fields ?? {}) as Record<string, IField>;
        for (const [key, field] of Object.entries(fields)) {
            if (!field || typeof field !== 'object') continue;
            const fHid = String((field as IField)._hid ?? '');
            if (fHid) out[fHid] = key;
        }
        return out;
    }, [display.entity?.fields]);

    const handlePaletteDrop = useCallback((
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction<PlacedField>) => void,
    ) => {
        // Standalone layout element (text / display / view). Same shape as the
        // FormDesigner branch — see FormDesignerInner.handlePaletteDrop.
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
            });
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            return;
        }

        const fieldHid = typeof activeData.fieldHid === 'string' ? activeData.fieldHid : undefined;
        if (!fieldHid) return;
        const id = newPlacementId();
        const fieldName = typeof activeData.fieldName === 'string' ? activeData.fieldName : undefined;
        const label = typeof activeData.label === 'string' ? activeData.label : undefined;
        dispatch({
            type: 'PLACED_SET',
            element: {
                id,
                itemHid: newPlacementItemHid(),
                element: fieldPlacementElement(fieldHid),
                ...(fieldName ? { fieldName } : {}),
                ...(label ? { label } : {}),
            },
        });
        dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: id, index });
    }, []);

    // Live display change-set carries the current placements (DisplaySync
    // keeps it in sync). Seeding from it — not only the saved
    // display.layouts — means a brand-new display's in-session placements
    // survive the layout-switch remount (they never exist in the saved
    // layout, so a saved-only seed would re-mount the placer empty).
    const liveDisplayChange = useChange('display', String(display._hid));

    const { initialElements, initialSlotAssignments, initialVisibilityGroups } = useMemo(() => {
        const elements: PlacedField[] = [];
        const assignments: Record<string, string[]> = {};
        const liveLayoutEntry = liveDisplayChange?.kind === 'update'
            ? (liveDisplayChange.data as IDisplay).layouts?.[0]
            : undefined;
        const slots = liveLayoutEntry?.slots ?? mainConfig?.slots;
        const visibilityGroups = liveLayoutEntry?.visibilityGroups ?? mainConfig?.visibilityGroups;
        if (!slots) return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };

        // A placement inside a placed card goes under the card's inner slot.
        const seedKeys = placementSeedSlotKeys(slots);
        for (const [index, slot] of slots.entries()) {
            const normalized = normalizeSlotElementRefs(slot.element);
            const kind = getSlotElementKind(normalized);
            if (!kind) continue;
            const fieldHidStr = normalized.field?.fieldReference as string | undefined;
            const field = fieldHidStr ? fieldsByHid[fieldHidStr] : undefined;
            // Carry every saved per-placement override (widget, read widget,
            // labelPlacement, condition) — DisplaySync writes them
            // back through the mirrored wire builder.
            const id = newPlacementId();
            elements.push({
                id,
                element: normalized,
                ...(field?.name ? { fieldName: field.name } : {}),
                label: field?.label,
                ...placementOverridesFromSlot(slot),
            });
            (assignments[seedKeys[index]] ??= []).push(id);
        }
        return { initialElements: elements, initialSlotAssignments: assignments, initialVisibilityGroups: visibilityGroups };
    }, [liveDisplayChange, mainConfig, fieldsByHid]);

    if (!chosenLayout) {
        return (
            <Box sx={{ p: 4 }}>
                <Text variant="body2" color="muted">
                    Display has no main layout to edit.
                </Text>
            </Box>
        );
    }

    return (
        <DesignerModeBoundary mode="display">
        <DataContextProvider contextName="displayDesignerScope">
        <DisplayDesignerScopePublisher
            entityFields={(display.entity?.fields ?? {}) as ISchema}
            entityBundle={display.entity?.bundle}
            entityName={display.entity?.name}
            previewValues={renderAsPreview ? previewValues : undefined}
            previewContentId={renderAsPreview ? previewContentId : undefined}
        />
        <HostContextPublisher contextSchema={editedDisplay.contextSchema} />
        <LayoutEntityProvider value={{ entityHid }}>
        <LayoutDesigner hid={chosenLayoutHid} data={chosenLayout} editable={!chosenIsTemplate}>
            <ElementPlacer<PlacedField>
                initialElements={initialElements}
                initialSlotAssignments={initialSlotAssignments}
                initialVisibilityGroups={initialVisibilityGroups}
                renderElement={(el) => {
                    const fHid = placedFieldHid(el);
                    const schemaKey = fHid ? schemaKeyByHid[fHid] : undefined;
                    const value = renderAsPreview && schemaKey && previewValues
                        ? get(previewValues, schemaKey)
                        : undefined;
                    // The canvas mirrors the runtime cascade: the editor opens the
                    // display's host boundary, the slot box re-provides the slot's
                    // proposal, and the placement's own override lands here.
                    // FieldChip renders the widget directly (not via FieldDisplay),
                    // so the context wouldn't otherwise be set.
                    return (
                        <FieldPresentationProvider labelPlacement={el.labelPlacement}>
                            <FieldChip
                                placement={el}
                                field={fHid ? fieldsByHid[fHid] : undefined}
                                structureMode={!renderAsPreview}
                                previewValue={value}
                            />
                        </FieldPresentationProvider>
                    );
                }}
                onPaletteDrop={handlePaletteDrop}
            >
                <DisplaySync
                    display={editedDisplay}
                    loadedDisplay={display}
                    displayHid={String(display._hid)}
                    entityHid={entityHid}
                    chosenLayoutHid={chosenLayoutHid}
                />
                <DisplayDesignerEditor
                    entity={editedDisplay.entity}
                    entityFields={entityFields}
                    displayLabel={editedDisplay.label}
                    templates={templates}
                    currentTemplateHid={chosenIsTemplate ? chosenLayoutHid : undefined}
                    onSelectTemplate={(template) => setChosenLayoutWithHistory(template)}
                    onSelectCustom={handleSelectCustom}
                    onTempHidsResolved={(tempToReal) => {
                        // A forked custom layout was created with a temp hid; map
                        // chosenLayout to its real hid so the next save UPDATEs the
                        // persisted layout instead of a stale temp id.
                        setChosenLayout((prev) => {
                            const real = prev?._hid ? tempToReal.get(String(prev._hid)) : undefined;
                            return real ? { ...prev!, _hid: real } : prev;
                        });
                    }}
                    saveActions={saveActions}
                    displayMetadata={{
                        label: editedDisplay.label,
                        name: editedDisplay.name,
                        bundle: editedDisplay.bundle,
                        description: typeof editedDisplay.description === 'string' ? editedDisplay.description : undefined,
                        defaultLabelPlacement: toLabelPlacement(editedDisplay.defaultLabelPlacement),
                        hideEmptyFields: editedDisplay.hideEmptyFields === true,
                    }}
                    onMetadataChange={handleMetadataChange}
                    displayHid={String(display._hid)}
                    entityHid={entityHid}
                    headerTitle={headerTitleValue}
                    onHeaderTitleChange={handleHeaderTitleChange}
                    actions={actionHids}
                    onActionsChange={handleActionsChange}
                />
            </ElementPlacer>
        </LayoutDesigner>
        </LayoutEntityProvider>
        </DataContextProvider>
        </DesignerModeBoundary>
    );
}

/**
 * Publishes the designer-time `contentValues` + `contentId` keys into the
 * surrounding `displayDesignerScope` DataContext instance. Mirrors what the
 * runtime page-navigation does at the route level, but scoped to the
 * designer so we don't clobber the outer navigation context:
 *
 *  - `contentValues`: schema = picked display's entity.fields; values =
 *    preview sample's values (or empty until the user picks one). Empty
 *    schema-only publishing is enough for the pill picker's autocomplete
 *    to suggest `contentValues:/<field>` paths.
 *  - `contentId`: schema = synthetic `{ contentId: FieldReference }` so
 *    the picker can offer the `contentId:/contentId` path; values =
 *    `{ contentId: previewContentId }`. The reference type is built from
 *    the entity (`Content__<bundle name>__<entity>`) so type-narrowed
 *    reference pickers downstream match against it. While the bundle name
 *    is not known it is the generic `Content`.
 *
 * Sits inside `<DataContextProvider contextName="displayDesignerScope">`
 * so its writes land on the inner instance and don't leak into the outer
 * page-navigation context.
 *
 * Exported for its spec.
 */
export function DisplayDesignerScopePublisher({
    entityFields,
    entityBundle,
    entityName,
    previewValues,
    previewContentId,
}: {
    entityFields: ISchema;
    entityBundle?: unknown;
    entityName?: string;
    previewValues?: IValues;
    previewContentId?: string;
}) {
    const [setContentValuesContext, setContentValues] = useDataContextSet("contentValues");
    const clearContentValuesContext = useDataContextClear("contentValues");
    const [setContentIdContext, setContentIdValues] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentIdContext = useDataContextClear("contentId");

    // The entity keeps its bundle as a hid, a content type carries the bundle name. Without a known
    // name the picker narrows to any content, never to a type with the hid in it.
    const { strictNameOf } = useBundleDirectory();
    const contentReferenceType = useMemo(
        () => entityContentTypeOf({ bundle: entityBundle, name: entityName }, strictNameOf) ?? 'Content',
        [entityBundle, entityName, strictNameOf],
    );

    const contentIdSchema = useMemo<ISchema>(() => ({
        contentId: {
            _hid: '__designerContentIdField__',
            type: 'field',
            fieldType: 'reference',
            name: 'contentId',
            label: 'Content ID',
            reference: { type: contentReferenceType },
        } as unknown as ISchema[string],
    }), [contentReferenceType]);

    useEffect(() => {
        setContentValuesContext({} as IValues, entityFields as Record<string, IField>);
        return () => { queueMicrotask(clearContentValuesContext); };
    }, [entityFields]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        setContentIdContext({ contentId: '' }, contentIdSchema);
        return () => { queueMicrotask(clearContentIdContext); };
    }, [contentIdSchema]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!previewValues) return;
        setContentValues(previewValues);
    }, [previewValues]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        setContentIdValues({ contentId: previewContentId ?? '' });
    }, [previewContentId]); // eslint-disable-line react-hooks/exhaustive-deps

    return null;
}
