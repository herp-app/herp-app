import type { IField, IFieldMultiple, IFieldTypeInformation, IFieldWidget, IListResponse, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { useMemo, useRef } from 'react';
import { Box, Typography } from '@mui/material';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { useResolvedField, useResolvedWidget } from './useResolved';
import { PlacementVisibilitySection } from '../layout/PlacementVisibilitySection';
import { useFieldUpdater } from './useFieldUpdater';
import { LayoutFieldsetRaw } from '../../../../../components/layout/components/LayoutFieldset';
import { FieldEditContext, InputWidgetChooserButton, DisplayWidgetChooserButton } from '../widget/WidgetChooserButton';
import { makePlacementWidgetChooserButton } from '../widget/PlacementWidgetChooserButton';
import ItemsChooserButton from '../structure/ItemsChooserButton';
import ManageStructureButton from '../structure/ManageStructureButton';
import ReferenceChooserButton from '../structure/ReferenceChooserButton';
import EnumerationItemsEditor from '../structure/EnumerationItemsEditor';
import DefaultValueOverride from '../widget/DefaultValueOverride';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';
import { useSaveVersion } from '../save/DesignerSave';
import { useDesignerMode, type DesignerMode } from '../state/designerMode.atom';

/**
 * Standalone Field-Edit component.
 *
 * Loads the field by `hid`, fetches its `IFieldTypeInformation` schema, and
 * renders a `<Form>` for the field's settings. Form-widget overrides:
 *
 *   - `defaultInputWidget`  → `<WidgetChooserButton mode="input">`
 *   - `defaultDisplayWidget`→ `<WidgetChooserButton mode="display">`
 *   - `items` (multiple only) → `<ItemsChooserButton>` — opens a Dialog with
 *      an items-fieldType picker and a nested `<FieldEdit>` for the items
 *      field.
 *
 * Locking: when the parent multiple's chosen widget is a combined-multi
 * (registered for `Field__<itemsType>` with `multiple: true`), the items
 * widget chooser inside the items dialog is rendered locked. Detected here
 * and forwarded as `lockItemsWidgets` in `FieldEditContext`.
 *
 * Saving: every form change pushes a full `field:update` snapshot into the
 * surrounding `<DesignerSave>`. Per DESIGNER_STRUCTURE.md the field is the
 * snapshot owner — the inner `<WidgetConfigurator>` skips its own `field:update`
 * push when given an `onWidgetCommit` callback (wired by the chooser button).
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
     *  Widgets fieldset gets a per-placement override chooser below the
     *  field-level defaults (`slot.widget` — see
     *  `notes/WIDGET_OVERRIDES_MIGRATION.md`). Unset for opens that don't
     *  come from a placement (no per-placement scope, no button). */
    placementId?: string;
    /** Set by a parent multiple-field whose chosen INPUT widget is a
     *  combined-multi: locks the items input chooser in the nested editor. */
    lockInputWidgets?: boolean;
    /** Same as `lockInputWidgets` but for the DISPLAY chooser, so input and
     *  display can lock independently in `'all'` mode. */
    lockDisplayWidgets?: boolean;
}

// Synthetic schema field key + hid for the per-placement widget chooser.
// Injected into `schemaForForm` when a `placementId` is in scope so the
// chooser renders inside the Widgets fieldset as a regular slot (mapped to
// `PlacementWidgetChooserButton` via `componentByPath`). Not real fields —
// never persisted, no `field:update` push. Split per chooser-role so the
// `'all'` designer mode can render both at once.
const PLACEMENT_INPUT_WIDGET_KEY = 'placementInputWidget';
const PLACEMENT_INPUT_WIDGET_HID = '__placementInputWidget';
const PLACEMENT_DISPLAY_WIDGET_KEY = 'placementDisplayWidget';
const PLACEMENT_DISPLAY_WIDGET_HID = '__placementDisplayWidget';

// Subset of field-settings that the form surfaces. Mirrors the legacy
// FieldEditPanel's `FIELDSETS` flattened. NOTE: `items` (FieldMultiple) and
// `fields` (FieldDocument / FieldBlock) are intentionally NOT in here —
// they're managed by `<ItemsChooserButton>` / `<ManageStructureButton>`
// rendered inline by FieldEdit (see JSX below). Including them in the form
// schema previously caused parent edits to clobber child fields, because
// the form atom held a stale snapshot the chooser buttons never updated.
const ALLOWED_FIELDS_INPUT = [
    'label', 'description', 'reference', 'format',
    'defaultInputWidget',
    'name', 'bundle', 'defaultValue', 'optional', 'options', 'unique',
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
const REFERENCE_FIELDS = ['reference'];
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

function getWidgetFields(designerMode: DesignerMode, hasPlacement: boolean): readonly string[] {
    const keys: string[] = [];
    if (designerMode === 'input' || designerMode === 'all') keys.push('defaultInputWidget');
    if (designerMode === 'display' || designerMode === 'all') keys.push('defaultDisplayWidget');
    if (hasPlacement) {
        if (designerMode === 'input' || designerMode === 'all') keys.push(PLACEMENT_INPUT_WIDGET_KEY);
        if (designerMode === 'display' || designerMode === 'all') keys.push(PLACEMENT_DISPLAY_WIDGET_KEY);
    }
    return keys;
}

export default function FieldEdit({
    hid,
    field: fieldProp,
    previewValue,
    placementId,
    lockInputWidgets,
    lockDisplayWidgets,
}: FieldEditProps) {
    const designerMode = useDesignerMode();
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
    const isEnumeration = field?.fieldType === 'enumeration';
    const items: IField | undefined = isMultiple ? (field as IFieldMultiple).items : undefined;

    const showsInput = designerMode === 'input' || designerMode === 'all';
    const showsDisplay = designerMode === 'display' || designerMode === 'all';

    // A persisted field already has a real `_hid`. Once a field exists on
    // disk renaming its `name` (the schema key in the parent entity /
    // document / block) is a multi-step migration: every BaseCollection
    // record carrying values under the old key has to be re-keyed, and
    // every reference in forms / displays / layouts has to follow. The
    // designer doesn't ship that flow yet, and naïve renames produce
    // duplicate keys in the parent's `fields` map (the old key isn't
    // removed) and orphaned values in the data. Until we wire a proper
    // rename migration we omit `name` from the settings form entirely
    // once a field is persisted — the auto-slug machine-name widget kept
    // accepting edits even with `disabled: true`, so the only reliable
    // lock is to drop the slot. tempHid-creates still expose `name` so
    // the user can pick one before the first save.
    const isPersistedField = !!hid && !hid.startsWith('__tmp_') && !hid.startsWith('__sim_');
    const NAME_OMITTED_FIELDS = useMemo(
        () => new Set<string>(isPersistedField ? ['name'] : []),
        [isPersistedField],
    );

    const schemaForForm = useMemo<ISchema>(() => {
        if (!fieldTypeInfo?.schema) return {};
        const allow = new Set<string>(getAllowedFields(designerMode));
        const out: ISchema = {};
        for (const [k, sub] of Object.entries(fieldTypeInfo.schema)) {
            if (!allow.has(k)) continue;
            // Drop `name` outright once the field is on disk — see comment
            // above on `NAME_OMITTED_FIELDS`. Display mode separately flags
            // `label` / `description` as read-only context-only inputs; in
            // 'all' mode those stay editable.
            if (NAME_OMITTED_FIELDS.has(k)) continue;
            if (designerMode === 'display' && DISPLAY_DISABLED_FIELDS.has(k)) {
                out[k] = { ...sub, disabled: true } as IField;
            } else {
                out[k] = sub;
            }
        }
        // Inject the synthetic per-placement widget slot(s) when a placement
        // is in scope. The componentByPath override below maps each key to a
        // `PlacementWidgetChooserButton` baked for its chooser role. The form
        // atom values are unused (placement state lives in ElementPlacer).
        if (placementId) {
            if (showsInput) {
                out[PLACEMENT_INPUT_WIDGET_KEY] = {
                    _hid: PLACEMENT_INPUT_WIDGET_HID,
                    type: 'field',
                    fieldType: 'string',
                    name: PLACEMENT_INPUT_WIDGET_KEY,
                    label: 'Input widget for this placement',
                } as unknown as IField;
            }
            if (showsDisplay) {
                out[PLACEMENT_DISPLAY_WIDGET_KEY] = {
                    _hid: PLACEMENT_DISPLAY_WIDGET_HID,
                    type: 'field',
                    fieldType: 'string',
                    name: PLACEMENT_DISPLAY_WIDGET_KEY,
                    label: 'Display widget for this placement',
                } as unknown as IField;
            }
        }
        return out;
    }, [fieldTypeInfo, designerMode, placementId, showsInput, showsDisplay, NAME_OMITTED_FIELDS]);

    const layouts = useMemo<LayoutField>(
        () => buildFieldEditLayout(schemaForForm, designerMode, !!placementId),
        [schemaForForm, designerMode, placementId],
    );

    // Combined-multi widgets — registered for the items field type with
    // `multiple: true`. Two independent queries (one per chooser role) so
    // input and display can lock independently; the unused side passes a
    // disabled fetch URL. A combined INPUT widget doesn't imply the matching
    // DISPLAY widget also covers the items.
    const combinedInputFilter = useMemo(() => {
        if (!isMultiple || !items || !showsInput) return null;
        return JSON.stringify({ widgetType: 'input', forFieldsOf: `Field__${items.fieldType}`, multiple: true });
    }, [isMultiple, items, showsInput]);
    const combinedDisplayFilter = useMemo(() => {
        if (!isMultiple || !items || !showsDisplay) return null;
        return JSON.stringify({ widgetType: 'display', forFieldsOf: `Field__${items.fieldType}`, multiple: true });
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
        showsDisplay && displaySide.hidRef && !displaySide.inline && !displaySide.hidRef.startsWith('__tmp_')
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

    // Two PlacementWidgetChooserButton variants (one per chooser role).
    // Each is bound to its role + placementId for componentByPath, which
    // only passes IFieldsInputWidgetProps.
    const PlacementInputButton = useMemo(() => {
        if (!placementId || !showsInput) return null;
        return makePlacementWidgetChooserButton('input', placementId);
    }, [placementId, showsInput]);
    const PlacementDisplayButton = useMemo(() => {
        if (!placementId || !showsDisplay) return null;
        return makePlacementWidgetChooserButton('display', placementId);
    }, [placementId, showsDisplay]);

    const overrides = useMemo<IFormOverrides>(() => {
        const entries: NonNullable<IFormOverrides['componentByPath']> = [
            [/^defaultInputWidget$/, InputWidgetChooserButton],
            [/^defaultDisplayWidget$/, DisplayWidgetChooserButton],
            [/^defaultValue$/, DefaultValueOverride],
        ];
        if (PlacementInputButton) entries.push([/^placementInputWidget$/, PlacementInputButton]);
        if (PlacementDisplayButton) entries.push([/^placementDisplayWidget$/, PlacementDisplayButton]);
        if (isReference) entries.push([/^reference$/, ReferenceChooserButton]);
        return { componentByPath: entries };
    }, [isReference, PlacementInputButton, PlacementDisplayButton]);

    const ctxValue = useMemo(() => {
        if (!field) return null;
        return {
            outerFieldHid: hid,
            field,
            previewValue,
            // Per-chooser-role lock flags. Each chooser button reads only the
            // flag for its own role; in 'all' mode both can be active
            // independently.
            lockInputWidgets: lockInputWidgets ?? false,
            lockDisplayWidgets: lockDisplayWidgets ?? false,
            // Locks to forward to the nested items `<FieldEdit>`.
            lockItemsInputWidgets: lockItemsInput,
            lockItemsDisplayWidgets: lockItemsDisplay,
            // `resolvedInputWidget` feeds `DefaultValueOverride` (input mode
            // only — defaultValue isn't surfaced in display mode).
            resolvedInputWidget: showsInput ? resolvedInputWidget : undefined,
        };
    }, [
        hid, field, previewValue,
        lockInputWidgets, lockDisplayWidgets,
        lockItemsInput, lockItemsDisplay,
        showsInput, resolvedInputWidget,
    ]);

    if (!field || !fieldTypeInfo || !ctxValue) {
        return (
            <Box sx={{ p: 2 }}>
                <Typography variant="body2" color="text.secondary">
                    <T>Loading field…</T>
                </Typography>
            </Box>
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
        <Box>
            <Box sx={{ mb: 1 }}>
                <Typography variant="subtitle1">{fieldTypeInfo.label}</Typography>
                {fieldTypeInfo.description && (
                    <Typography variant="caption" color="text.secondary">{fieldTypeInfo.description}</Typography>
                )}
            </Box>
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
                {/* Per-placement visibility (field placements) — gates this
                    placement; mirrors the standalone-element Visibility section. */}
                <PlacementVisibilitySection placementId={placementId} />
            </FieldEditContext.Provider>
        </Box>
    );
}

// ── Layout builder ──────────────────────────────────────────────────

/**
 * Build a hardcoded fieldset layout for the field-edit form.
 *
 * Sections (in order, empty groups skipped):
 *   1. Identity   — bundle, name, label, description
 *   2. Items      — items (enumeration values, multiple's items chooser)
 *   3. Widgets    — defaultInputWidget, defaultDisplayWidget
 *   4. Advanced   — everything else, collapsed by default
 *
 * Each group wraps a single slot inside one fieldset (or collapse for the
 * Advanced section); all fields in the group are assigned to that slot.
 */
function buildFieldEditLayout(schema: ISchema, designerMode: DesignerMode, hasPlacement: boolean): LayoutField {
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
    const widgetFields = getWidgetFields(designerMode, hasPlacement);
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
        pushFieldset('widgets', widgetLabel, widgetFields);

        const explicit = new Set<string>([
            ...identityFields, ...REFERENCE_FIELDS, ...widgetFields,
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
