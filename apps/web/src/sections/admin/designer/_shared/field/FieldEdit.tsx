import type { FieldPath, IField, IFieldMultiple, IFieldTypeInformation, IFieldWidget, IListResponse, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import type { ReactElement } from 'react';
import { Text } from "herp-ui";
import { fieldTypeOf } from 'herp-types';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { useCallback, useContext, useMemo, useRef } from 'react';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { useResolvedField, useResolvedWidget } from './useResolved';
import { PlacementVisibilitySection } from '../layout/PlacementVisibilitySection';
import { PlacementPresentationSection } from '../layout/PlacementPresentationSection';
import { useFieldUpdater } from './useFieldUpdater';
import { LayoutFieldsetRaw } from '../../../../../components/layout/components/LayoutFieldset';
import WidgetChooser, { FieldEditContext, InputWidgetChooser, DisplayWidgetChooser } from '../widget/WidgetChooser';
import { bindDependentSettings } from './bindDependentSettings';
import ItemsChooserButton from '../structure/ItemsChooserButton';
import ManageStructureButton from '../structure/ManageStructureButton';
import ReferenceChooserButton from '../structure/ReferenceChooserButton';
import ReferenceTargetsChooser from './ReferenceTargetsChooser';
import EnumerationItemsEditor from '../structure/EnumerationItemsEditor';
import DefaultValueOverride from '../widget/DefaultValueOverride';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';
import { useSaveVersion } from '../save/DesignerSave';
import { useDesignerMode, type DesignerMode } from '../state/designerMode.atom';
import { FIELD_SETTINGS_DATA_INPUT, wrapPillSettings } from './fieldSettingsDataInput';

import u from "../../../../../ui/layout/utils.module.css";
/**
 * @file Standalone Field-Edit component (its boxes on herp-ui, handover 10.10).
 *
 * Loads the field by `hid`, fetches its `IFieldTypeInformation` schema, and
 * renders a `<Form>` for the field's settings. Form-widget overrides:
 *
 *   - `defaultInputWidget`  → `<WidgetChooserButton mode="input">`
 *   - `defaultDisplayWidget`→ `<WidgetChooserButton mode="display">`
 *   - `reference` (reference only) → `<ReferenceChooserButton>` — the one
 *      entity the field points to, plus its option filter.
 *   - `references` (referenceMultiple only) → `<ReferenceTargetsChooser>` —
 *      the entities the field may link to; none picked = any content entity.
 *   - `items` (multiple only) → `<ItemsChooserButton>` — opens a Dialog with
 *      an items-fieldType picker and a nested `<FieldEdit>` for the items
 *      field.
 *   - `options.prefix` / `options.suffix` → pill input (fieldSettingsDataInput). The picker offers the
 *      current user and tenant and the record of the designer with its referenced fields. The
 *      settings form does not publish its own values, so it never hides that record.
 *   - `format` of a serial field → pill input with the pill types of the field type, its context
 *      pills offer the record being created as `record` (fieldSettingsDataInput).
 *
 * Locking: when the parent multiple's chosen widget is a combined-multi
 * (registered for `Field__<itemsType>` with `multiple: true`), the items
 * widget chooser inside the items dialog is rendered locked. Detected here
 * and forwarded as `lockItemsWidgets` in `FieldEditContext`.
 *
 * Placement scope (opened from a canvas chip): below the settings form sit the
 * read-widget chooser (form designer only — the placement's `displayWidget`,
 * which display hosts render instead of `widget`), the placement's
 * presentation (label placement, both designers) and its
 * visibility.
 *
 * Saving: every form change pushes a full `field:update` snapshot into the
 * surrounding `<DesignerSave>`. The field owns the snapshot, so the inner
 * `<WidgetConfigurator>` skips its own `field:update` push when it gets an
 * `onWidgetCommit` callback (the chooser button wires it).
 */

export interface FieldEditProps {
    /** Hid of the field to edit. */
    hid: string;
    /** Optional preloaded field — skips internal fetch. */
    field?: IField;
    /** Optional real value passed through to the inner display-widget preview. */
    previewValue?: unknown;
    /** ElementPlacer placement id when the FieldEdit is opened from a
     *  canvas chip click (FormDesigner / DisplayDesigner). When set, the
     *  Widgets fieldset gets a per-placement override chooser (`slot.widget`)
     *  below the field-level defaults. Unset for opens that don't
     *  come from a placement (no per-placement scope, no button). */
    placementId?: string;
    /** Set by a parent multiple-field whose chosen INPUT widget is a
     *  combined-multi: locks the items input chooser in the nested editor. */
    lockInputWidgets?: boolean;
    /** Same as `lockInputWidgets` but for the DISPLAY chooser, so input and
     *  display can lock independently in `'all'` mode. */
    lockDisplayWidgets?: boolean;
    /** Settings keys the form must NOT surface — e.g. `name` when the editor
     *  hosts a dynamic-document REFINEMENT, whose key binds it to the
     *  inherited entry. */
    omitSettings?: readonly string[];
    /** Gate for every nested field-type picker. `role` names the asking
     *  picker — `'items'` (a multiple's items chooser) may follow different
     *  rules than `'structure'` (group members). Not given → inherited from
     *  an outer FieldEditContext, so a host's gate (e.g. `allowedFieldTypes`
     *  of a dynamic document schema) reaches arbitrarily deep nesting;
     *  absent everywhere → all types. */
    fieldTypeFilter?: (type: IFieldTypeInformation, role: 'items' | 'structure') => boolean;
}

// Subset of field-settings that the form surfaces. Mirrors the legacy
// FieldEditPanel's `FIELDSETS` flattened. NOTE: `items` (FieldMultiple) and
// `fields` (FieldDocument / FieldBlock) are intentionally NOT in here —
// they're managed by `<ItemsChooserButton>` / `<ManageStructureButton>`
// rendered inline by FieldEdit (see JSX below). Including them in the form
// schema previously caused parent edits to clobber child fields, because
// the form atom held a stale snapshot the chooser buttons never updated.
const ALLOWED_FIELDS_INPUT = [
    'label', 'description', 'reference', 'references', 'format',
    'defaultInputWidget',
    'name', 'bundle', 'defaultValue', 'optional', 'options', 'unique', 'index',
    'assetType', 'vocabulary',
] as const;

// Display mode (DisplayDesigner sidebar): basic identity + display widget.
const ALLOWED_FIELDS_DISPLAY = [
    'label', 'description', 'defaultDisplayWidget',
] as const;

// Hardcoded fieldset layout. Identity / Widgets are rendered as
// fieldsets, in that order; everything else lands in a collapsed "Advanced"
// section. Empty groups (no matching schema fields) are skipped.
const IDENTITY_FIELDS = ['label', 'description', 'name', 'bundle'];
const IDENTITY_FIELDS_DISPLAY = ['label', 'description'];
// `reference` (FieldReference: one entity) / `references` (FieldReferenceMultiple: the entities
// it may link, none = any content entity).
const REFERENCE_FIELDS = ['reference', 'references'];
// FieldAsset settings — which AssetType the slot accepts. Many files =
// FieldMultiple with items: asset, so there is no multiple toggle here.
const ASSET_FIELDS = ['assetType'];
// FieldVocabulary — which vocabulary record supplies the terms.
const VOCABULARY_FIELDS = ['vocabulary'];
// Disabled in display mode — read-only inspection.
const DISPLAY_DISABLED_FIELDS = new Set<string>(['label', 'description']);

// Resolve which field-settings keys + widget-chooser keys are surfaced for
// the active designer mode. `'input'` → input chooser + full settings;
// `'display'` → display chooser + reduced (label/description) settings;
// `'all'` → union of both (used when authoring both sides at once).
function getAllowedFields(designerMode: DesignerMode): readonly string[] {
    if (designerMode === 'display') return ALLOWED_FIELDS_DISPLAY;
    if (designerMode === 'input') return ALLOWED_FIELDS_INPUT;
    return Array.from(new Set([...ALLOWED_FIELDS_INPUT, ...ALLOWED_FIELDS_DISPLAY]));
}

function getIdentityFields(designerMode: DesignerMode): readonly string[] {
    if (designerMode === 'display') return IDENTITY_FIELDS_DISPLAY;
    return IDENTITY_FIELDS;
}

function getWidgetFields(designerMode: DesignerMode): readonly string[] {
    const keys: string[] = [];
    // One unified WidgetChooser per role — it handles both the field default
    // and the per-placement override internally (see WidgetChooser).
    if (designerMode === 'input' || designerMode === 'all') keys.push('defaultInputWidget');
    if (designerMode === 'display' || designerMode === 'all') keys.push('defaultDisplayWidget');
    return keys;
}

export default function FieldEdit({
    hid,
    field: fieldProp,
    previewValue,
    placementId,
    lockInputWidgets,
    lockDisplayWidgets,
    omitSettings,
    fieldTypeFilter,
}: FieldEditProps) {
    const designerMode = useDesignerMode();
    // A nested editor (items dialog, structure modal) inherits the host's
    // type gate through the outer context — see `FieldEditProps.fieldTypeFilter`.
    const parentCtx = useContext(FieldEditContext);
    const effectiveTypeFilter = fieldTypeFilter ?? parentCtx?.fieldTypeFilter;
    // Bumps after every successful save. Folded into the Form key below so
    // the inner `<Form>` remounts and re-seeds its atoms from the post-save
    // (rotated) field state. Without this remount, chooser-button atoms
    // keep their pre-save tempHid strings even after the store has been
    // rotated to realHids, and the chooser-buttons render as "Default"
    // until the user deselects + reselects the field by hand.
    const saveVersion = useSaveVersion();
    const pushFieldUpdate = useFieldUpdater();
    // Suppress `<FormAction>`'s default Save button — it has no submit
    // wiring here (changes flow through `onChange` into DesignerSave) and
    // would just sit there inert at the bottom of the form. Same pattern as
    // FieldPreviewInputForm: passing any ref makes FormAction render null.
    const formActionRef = useRef<FormActionRef>(null);

    // Skip backend fetches for tempHids and just-saved sim/synthetic hids —
    // those fields exist only in DesignerSave (pending changes or saved
    // snapshot), and a `/fields/<...>` lookup would 500/404.
    const isTempHid = !fieldProp && hid.startsWith('__tmp_');
    const isSimHid = !fieldProp && hid.startsWith('__sim_');
    const fieldQuery = useConfiguration<IField>(
        fieldProp || isTempHid || isSimHid ? undefined : `/fields/${hid}`,
    );
    const loadedFallback = fieldProp ?? fieldQuery.data;
    // Single resolution path — change-set → savedSnapshot → loaded fallback.
    // Builds the live-merged field for type/widget edits pushed via children
    // (e.g. items-fieldType picker) without waiting for save+reload.
    const field = useResolvedField(hid, loadedFallback);

    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    const fieldTypes = fieldTypesQuery.data ?? [];
    const fieldTypeInfo = useMemo<IFieldTypeInformation | undefined>(() => {
        if (!field) return undefined;
        return fieldTypes.find((ft) => ft.fieldType === field.fieldType);
    }, [field, fieldTypes]);

    const isMultiple = field?.fieldType === 'multiple';
    const hasSubFields = field?.fieldType === 'document' || field?.fieldType === 'block';
    const isReference = field?.fieldType === 'reference';
    const isReferenceMultiple = field?.fieldType === 'referenceMultiple';
    const isEnumeration = field?.fieldType === 'enumeration';
    const items: IField | undefined = isMultiple ? (field as IFieldMultiple).items : undefined;

    const showsInput = designerMode === 'input' || designerMode === 'all';
    const showsDisplay = designerMode === 'display' || designerMode === 'all';
    // Form designer with a placement: the placement's read widget (`displayWidget`)
    // gets its own chooser outside the settings form, seeded from the field's
    // default display widget.
    const showsReadWidget = designerMode === 'input' && !!placementId;
    const resolvesDisplay = showsDisplay || showsReadWidget;

    // Renaming a persisted field is now supported: the save gate captures a data-migration decision
    // (rename the stored key vs drop the values) and the API re-keys existing records at persist.
    // So `name` stays editable for saved fields, not just fresh tempHid creates.

    const schemaForForm = useMemo<ISchema>(() => {
        if (!fieldTypeInfo?.schema) return {};
        const allow = new Set<string>(getAllowedFields(designerMode));
        for (const key of omitSettings ?? []) allow.delete(key);
        const out: ISchema = {};
        for (const [k, sub] of Object.entries(fieldTypeInfo.schema)) {
            if (!allow.has(k)) continue;
            // Display mode shows `label` / `description` as read-only context (`options.disabled`,
            // the flag the input widgets read); in 'all' mode those stay editable.
            if (designerMode === 'display' && DISPLAY_DISABLED_FIELDS.has(k)) {
                out[k] = { ...sub, options: { ...(sub.options ?? {}), disabled: true } } as IField;
            } else {
                out[k] = sub;
            }
        }
        // Settings meta may declare `bindSetting` dependencies (e.g. the
        // allowed-terms picker bound to the field's own vocabulary) — inject
        // the field's current values, or hide the setting until they exist.
        return field ? bindDependentSettings(out, field) : out;
    }, [fieldTypeInfo, designerMode, omitSettings, field]);

    const layouts = useMemo<LayoutField>(
        () => buildFieldEditLayout(schemaForForm, designerMode),
        [schemaForForm, designerMode],
    );

    // Combined-multi widgets — registered for the items field type with
    // `multiple: true`. Two independent queries (one per chooser role) so
    // input and display can lock independently; the unused side passes a
    // disabled fetch URL. A combined INPUT widget doesn't imply the matching
    // DISPLAY widget also covers the items.
    const combinedInputFilter = useMemo(() => {
        if (!isMultiple || !items || !showsInput) return null;
        return JSON.stringify({ widgetType: 'input', forFieldsOf: fieldTypeOf(items.fieldType), multiple: true });
    }, [isMultiple, items, showsInput]);
    const combinedDisplayFilter = useMemo(() => {
        if (!isMultiple || !items || !showsDisplay) return null;
        return JSON.stringify({ widgetType: 'display', forFieldsOf: fieldTypeOf(items.fieldType), multiple: true });
    }, [isMultiple, items, showsDisplay]);
    const combinedInputQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        combinedInputFilter ? `/fieldWidgets/types?filter=${encodeURIComponent(combinedInputFilter)}` : undefined,
    );
    const combinedDisplayQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        combinedDisplayFilter ? `/fieldWidgets/types?filter=${encodeURIComponent(combinedDisplayFilter)}` : undefined,
    );

    // Resolve the parent's widget per chooser role. Each side reads its own
    // ref field, runs its own fetch, and yields a separate widget for the
    // lock check. Resolution shape varies (hid string vs. inline embedded
    // object) — `useResolvedWidget` walks change-set → saved → fallback.
    const resolveParentSide = (side: 'input' | 'display') => {
        const key: keyof IField = side === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
        const ref = field?.[key];
        const hidRef = ref ? getHid(ref as Parameters<typeof getHid>[0]) : '';
        const inline = ref && typeof ref === 'object' && 'widgetType' in ref
            && (ref as IFieldWidget).widgetType
            ? (ref as IFieldWidget)
            : undefined;
        return { hidRef, inline };
    };
    const inputSide = useMemo(() => resolveParentSide('input'), [field]);
    const displaySide = useMemo(() => resolveParentSide('display'), [field]);
    const fetchedInput = useConfiguration<IFieldWidget>(
        showsInput && inputSide.hidRef && !inputSide.inline && !inputSide.hidRef.startsWith('__tmp_')
            ? `/fieldWidgets/${inputSide.hidRef}` : undefined,
    );
    const fetchedDisplay = useConfiguration<IFieldWidget>(
        resolvesDisplay && displaySide.hidRef && !displaySide.inline && !displaySide.hidRef.startsWith('__tmp_')
            ? `/fieldWidgets/${displaySide.hidRef}` : undefined,
    );
    const resolvedInputWidget = useResolvedWidget(
        inputSide.hidRef, 'input', inputSide.inline ?? fetchedInput.data ?? undefined,
    );
    const resolvedDisplayWidget = useResolvedWidget(
        displaySide.hidRef, 'display', displaySide.inline ?? fetchedDisplay.data ?? undefined,
    );

    const lockItemsInput = useMemo(() => {
        if (!isMultiple || !showsInput || !resolvedInputWidget?.widgetType) return false;
        const typeHid = getHid(resolvedInputWidget.widgetType);
        const combinedHids = (combinedInputQuery.data?.data ?? []).map((wt) => getHid(wt._hid));
        return combinedHids.includes(typeHid);
    }, [isMultiple, showsInput, resolvedInputWidget, combinedInputQuery.data]);
    const lockItemsDisplay = useMemo(() => {
        if (!isMultiple || !showsDisplay || !resolvedDisplayWidget?.widgetType) return false;
        const typeHid = getHid(resolvedDisplayWidget.widgetType);
        const combinedHids = (combinedDisplayQuery.data?.data ?? []).map((wt) => getHid(wt._hid));
        return combinedHids.includes(typeHid);
    }, [isMultiple, showsDisplay, resolvedDisplayWidget, combinedDisplayQuery.data]);

    const overrides = useMemo<IFormOverrides>(() => {
        // One unified WidgetChooser per role on the default-widget slot — it
        // resolves the per-placement override (via `placementId` in context)
        // internally, so there are no separate placement slots anymore.
        const entries: NonNullable<IFormOverrides['componentByPath']> = [
            [/^defaultInputWidget$/, InputWidgetChooser],
            [/^defaultDisplayWidget$/, DisplayWidgetChooser],
            [/^defaultValue$/, DefaultValueOverride],
        ];
        if (isReference) entries.push([/^reference$/, ReferenceChooserButton]);
        if (isReferenceMultiple) entries.push([/^references$/, ReferenceTargetsChooser]);
        return { componentByPath: entries, dataInputByPath: FIELD_SETTINGS_DATA_INPUT };
    }, [isReference, isReferenceMultiple]);

    // The rows with pills get the record of the designer; the format only on a serial field.
    const fieldType = field?.fieldType;
    const pillSettingsWrapper = useCallback(
        (props: { children: ReactElement; path: FieldPath }) => wrapPillSettings({ ...props, fieldType }),
        [fieldType],
    );

    const ctxValue = useMemo(() => {
        if (!field) return null;
        return {
            outerFieldHid: hid,
            field,
            previewValue,
            // Active placement — lets the WidgetChooser resolve + manage the
            // per-placement override. Absent → default-only chooser.
            placementId,
            // Per-chooser-role lock flags. Each chooser reads only the flag for
            // its own role; in 'all' mode both can be active independently.
            lockInputWidgets: lockInputWidgets ?? false,
            lockDisplayWidgets: lockDisplayWidgets ?? false,
            // Locks to forward to the nested items `<FieldEdit>`.
            lockItemsInputWidgets: lockItemsInput,
            lockItemsDisplayWidgets: lockItemsDisplay,
            // Resolved default widgets — feed the chooser's type label, the
            // override seed, and `DefaultValueOverride` (input only).
            resolvedInputWidget: showsInput ? resolvedInputWidget : undefined,
            resolvedDisplayWidget: showsDisplay ? resolvedDisplayWidget : undefined,
            // Gate for the nested type pickers, own prop or inherited.
            fieldTypeFilter: effectiveTypeFilter,
        };
    }, [
        hid, field, previewValue, placementId,
        lockInputWidgets, lockDisplayWidgets,
        lockItemsInput, lockItemsDisplay,
        showsInput, resolvedInputWidget,
        showsDisplay, resolvedDisplayWidget,
        effectiveTypeFilter,
    ]);

    // The read-widget chooser's context: same field + placement, display role
    // overriding `displayWidget`, resolved default display widget as its seed.
    const readWidgetCtxValue = useMemo(() => {
        if (!ctxValue || !showsReadWidget) return null;
        return {
            ...ctxValue,
            displayOverrideKey: 'displayWidget' as const,
            resolvedDisplayWidget,
        };
    }, [ctxValue, showsReadWidget, resolvedDisplayWidget]);

    // "Edit default anyway" in the read-widget chooser edits the field's default
    // display widget (it is not part of the form designer's settings form).
    const handleDefaultDisplayWidgetChange = useCallback((widget: unknown) => {
        if (!field) return;
        pushFieldUpdate(field, { defaultDisplayWidget: widget } as Partial<IField>);
    }, [field, pushFieldUpdate]);

    if (!field || !fieldTypeInfo || !ctxValue) {
        return (
            <div className={u.p2}>
                <Text variant="body2" color="muted">
                    <T>Loading field…</T>
                </Text>
            </div>
        );
    }

    const handleChange = (changedValues: IValues) => {
        // Snapshot push — DesignerSave stores snapshots, not patches, and a
        // later push for the same hid replaces an earlier one. `name`
        // deliberately flows through so the machine-name widget's auto-slug
        // from a renamed label takes effect; the entity's `fields` record is
        // re-keyed by FormDesignerInner.
        pushFieldUpdate(field, changedValues as Partial<IField>);
    };

    return (
        <div>
            <div className={u.mb1}>
                <Text variant="subtitle1">{fieldTypeInfo.label}</Text>
                {fieldTypeInfo.description && (
                    <Text variant="caption" color="muted">{fieldTypeInfo.description}</Text>
                )}
            </div>
            <FieldEditContext.Provider value={ctxValue}>
                {/* `items` / `fields` editors live OUTSIDE the form on
                    purpose — they manage child-field state via direct
                    `field:update` pushes to DesignerSave, not through a
                    form atom. Hosting them as form-widget overrides would
                    reintroduce the stale-snapshot-clobbers-store bug.
                    Wrapped in `LayoutFieldsetRaw` so the visual chrome
                    matches the form's other fieldsets (Identity / Widgets
                    / Advanced). */}
                {isMultiple && (
                    <LayoutFieldsetRaw _hid="" label="Items">
                        <ItemsChooserButton />
                    </LayoutFieldsetRaw>
                )}
                {hasSubFields && (
                    <LayoutFieldsetRaw _hid="" label="Structure">
                        <ManageStructureButton />
                    </LayoutFieldsetRaw>
                )}
                {isEnumeration && showsInput && (
                    <LayoutFieldsetRaw _hid="" label="Items">
                        <EnumerationItemsEditor />
                    </LayoutFieldsetRaw>
                )}
                <Form
                    hid="fieldEdit"
                    name="fieldEdit"
                    schema={schemaForForm}
                    layouts={layouts}
                    values={field as IValues}
                    onChange={handleChange}
                    overrides={overrides}
                    fieldWrapper={pillSettingsWrapper}
                    // The settings of a field are no record: publishing them as `formValues`
                    // would hide the record of the designer from the pill pickers.
                    publishContext={false}
                    actionRef={formActionRef}
                    // Remount on field switch — Form is schema-initial-only, so
                    // selecting a different field of the same fieldType would
                    // otherwise keep the previous field's atoms. The
                    // `saveVersion` suffix forces the same remount after every
                    // successful save so chooser atoms re-seed from the now-
                    // rotated store (otherwise the WidgetChooserButton still
                    // shows pre-save tempHids and renders as "Default").
                    key={`${hid}::${field.fieldType}::${saveVersion}`}
                />
                {readWidgetCtxValue && (
                    <FieldEditContext.Provider value={readWidgetCtxValue}>
                        <LayoutFieldsetRaw _hid="" label="Read view">
                            <WidgetChooser mode="display" onChange={handleDefaultDisplayWidgetChange} />
                        </LayoutFieldsetRaw>
                    </FieldEditContext.Provider>
                )}
                {/* Per-placement presentation (label placement) — both designers;
                    one placement serves both modes.
                    Sits above Visibility. */}
                <PlacementPresentationSection placementId={placementId} />
                {/* Per-placement visibility (field placements) — gates this
                    placement; mirrors the standalone-element Visibility section. */}
                <PlacementVisibilitySection placementId={placementId} />
            </FieldEditContext.Provider>
        </div>
    );
}

// ── Layout builder ──────────────────────────────────────────────────

/**
 * Build a hardcoded fieldset layout for the field-edit form.
 *
 * Sections (in order, empty groups skipped):
 *   1. Identity   — bundle, name, label, description
 *   2. Reference  — reference / references; then Asset, Vocabulary
 *   3. Widgets    — defaultInputWidget, defaultDisplayWidget
 *   4. Advanced   — everything else, collapsed by default
 *
 * Each group wraps a single slot inside one fieldset (or collapse for the
 * Advanced section); all fields in the group are assigned to that slot.
 */
function buildFieldEditLayout(schema: ISchema, designerMode: DesignerMode): LayoutField {
    const hidByName: Record<string, string> = {};
    for (const [name, f] of Object.entries(schema)) {
        if (f._hid) hidByName[name] = String(f._hid);
    }

    const slots: ILayoutSlotMapping[] = [];
    const elements: ILayoutElement[] = [];

    const pushFieldset = (slotId: string, label: string, fieldNames: readonly string[]) => {
        const available = fieldNames.filter((n) => hidByName[n]);
        if (available.length === 0) return;
        elements.push({
            fieldset: {
                id: slotId,
                props: {
                    label,
                    region: {
                        id: `region-${slotId}`,
                        layout: 'stack',
                        gap: 'sm',
                        elements: [{ slot: { id: slotId } }],
                    },
                },
            },
        });
        for (const name of available) {
            slots.push({ slotId, element: { field: { fieldReference: hidByName[name] } } });
        }
    };

    const pushCollapse = (slotId: string, title: string, fieldNames: readonly string[]) => {
        const available = fieldNames.filter((n) => hidByName[n]);
        if (available.length === 0) return;
        elements.push({
            collapse: {
                id: slotId,
                props: {
                    title,
                    defaultOpen: false,
                    region: {
                        id: `region-${slotId}`,
                        layout: 'stack',
                        gap: 'sm',
                        elements: [{ slot: { id: slotId } }],
                    },
                },
            },
        });
        for (const name of available) {
            slots.push({ slotId, element: { field: { fieldReference: hidByName[name] } } });
        }
    };

    const identityFields = getIdentityFields(designerMode);
    const widgetFields = getWidgetFields(designerMode);
    const widgetLabel = designerMode === 'display' ? 'Widget' : 'Widgets';

    if (designerMode === 'display') {
        // Trimmed editor for the DisplayDesigner sidebar: read-only identity
        // + display widget. `items` (Multiple) and `fields` (Document/Block)
        // are managed by buttons rendered inline by FieldEdit, not by the
        // form — see FieldEdit's JSX.
        pushFieldset('identity', 'Identity', identityFields);
        pushFieldset('widgets', widgetLabel, widgetFields);
    } else {
        pushFieldset('identity', 'Identity', identityFields);
        pushFieldset('reference', 'Reference', REFERENCE_FIELDS);
        pushFieldset('asset', 'Asset', ASSET_FIELDS);
        pushFieldset('vocabulary', 'Vocabulary', VOCABULARY_FIELDS);
        pushFieldset('widgets', widgetLabel, widgetFields);

        const explicit = new Set<string>([
            ...identityFields, ...REFERENCE_FIELDS, ...ASSET_FIELDS, ...VOCABULARY_FIELDS, ...widgetFields,
        ]);
        const advancedNames = Object.keys(schema).filter((n) => !explicit.has(n) && hidByName[n]);
        pushCollapse('advanced', 'Advanced', advancedNames);
    }

    return [{
        layout: {
            _hid: '',
            type: 'layout',
            bundle: '',
            name: 'fieldEditLayout',
            label: 'Field Edit Layout',
            root: { id: 'root', layout: 'stack', gap: 'md', elements },
        },
        slots,
    }];
}
