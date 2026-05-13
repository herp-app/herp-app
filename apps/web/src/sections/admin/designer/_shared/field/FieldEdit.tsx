import type { IField, IFieldMultiple, IFieldTypeInformation, IFieldWidget, IListResponse, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { useMemo, useRef } from 'react';
import { Box, Typography } from '@mui/material';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedField, useResolvedWidget } from './useResolved';
import { FieldEditContext, InputWidgetChooserButton, DisplayWidgetChooserButton } from '../widget/WidgetChooserButton';
import { makePlacementWidgetChooserButton } from '../widget/PlacementWidgetChooserButton';
import ItemsChooserButton from '../structure/ItemsChooserButton';
import ManageStructureButton from '../structure/ManageStructureButton';
import ReferenceChooserButton from '../structure/ReferenceChooserButton';
import DefaultValueOverride from '../widget/DefaultValueOverride';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';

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
 * snapshot owner — the inner `<WidgetSelector>` skips its own `field:update`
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
     *  Widgets fieldset gets a third chooser above the two defaults: a
     *  per-placement widget override (`slot.widget` — see
     *  `notes/WIDGET_OVERRIDES_MIGRATION.md`). Unset for opens that don't
     *  come from a placement (no per-placement scope, no button). */
    placementId?: string;
    /** When true, widget chooser buttons in this editor render as disabled
     *  with a lock icon. Set by a parent multiple-field whose chosen widget
     *  is a combined-multi (it owns rendering for the items widget). */
    lockWidgets?: boolean;
    /** Editor context: `'input'` (FormDesigner, default) surfaces the full
     *  field-settings form. `'display'` (DisplayDesigner) trims the form to
     *  read-only `name` + `description`, the `items` sub-editor (for multiple
     *  fields), and only the `defaultDisplayWidget` chooser. */
    mode?: 'input' | 'display';
}

// Synthetic schema field key + hid for the per-placement widget chooser.
// Injected into `schemaForForm` when a `placementId` is in scope so the
// chooser renders inside the Widgets fieldset as a regular slot (mapped
// to `PlacementWidgetChooserButton` via `componentByPath`). Not a real
// field — never persisted, no `field:update` push.
const PLACEMENT_WIDGET_KEY = 'placementWidget';
const PLACEMENT_WIDGET_HID = '__placementWidget';

// Subset of field-settings that the editor surfaces. Mirrors the legacy
// FieldEditPanel's `FIELDSETS` flattened.
const ALLOWED_FIELDS_INPUT = [
    'label', 'description', 'reference', 'items', 'fields', 'format',
    'defaultInputWidget', 'defaultDisplayWidget',
    'name', 'bundle', 'defaultValue', 'optional', 'options', 'unique',
] as const;

// Display mode (DisplayDesigner sidebar): the user can only inspect basic
// identity + adjust the display widget. `items` survives so multiple-fields
// keep their item-widget editor.
const ALLOWED_FIELDS_DISPLAY = [
    'label', 'description', 'items', 'defaultDisplayWidget',
] as const;

// Hardcoded fieldset layout. Identity / Items / Widgets are rendered as
// fieldsets, in that order; everything else lands in a collapsed "Advanced"
// section. Empty groups (no matching schema fields) are skipped.
const IDENTITY_FIELDS = ['label', 'description', 'name', 'bundle'];
const IDENTITY_FIELDS_DISPLAY = ['label', 'description'];
const ITEMS_FIELDS = ['items'];
const STRUCTURE_FIELDS = ['fields'];
const REFERENCE_FIELDS = ['reference'];
// `placementWidget` is the synthetic per-placement override slot (only
// present when FieldEdit has a `placementId`); it sits at the top of the
// Widgets fieldset, above the two field-level defaults.
const WIDGET_FIELDS = [PLACEMENT_WIDGET_KEY, 'defaultInputWidget', 'defaultDisplayWidget'];
const WIDGET_FIELDS_DISPLAY = [PLACEMENT_WIDGET_KEY, 'defaultDisplayWidget'];
// Disabled in display mode — read-only inspection.
const DISPLAY_DISABLED_FIELDS = new Set<string>(['label', 'description']);

export default function FieldEdit({ hid, field: fieldProp, previewValue, placementId, lockWidgets, mode = 'input' }: FieldEditProps) {
    const { pushChange } = useDesignerSave();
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
    const items: IField | undefined = isMultiple ? (field as IFieldMultiple).items : undefined;

    const schemaForForm = useMemo<ISchema>(() => {
        if (!fieldTypeInfo?.schema) return {};
        const allow = new Set<string>(mode === 'display' ? ALLOWED_FIELDS_DISPLAY : ALLOWED_FIELDS_INPUT);
        const out: ISchema = {};
        for (const [k, sub] of Object.entries(fieldTypeInfo.schema)) {
            if (!allow.has(k)) continue;
            // Display mode flags `name` and `description` as read-only —
            // they're shown for context but the user shouldn't edit them
            // from the placement-level sidebar.
            if (mode === 'display' && DISPLAY_DISABLED_FIELDS.has(k)) {
                out[k] = { ...sub, disabled: true } as IField;
            } else {
                out[k] = sub;
            }
        }
        // Inject the synthetic per-placement widget slot when a placement is
        // in scope. The componentByPath override below renders it as the
        // PlacementWidgetChooserButton; the form atom value is unused
        // (placement state lives in ElementPlacer).
        if (placementId) {
            out[PLACEMENT_WIDGET_KEY] = {
                _hid: PLACEMENT_WIDGET_HID,
                type: 'field',
                fieldType: 'string',
                name: PLACEMENT_WIDGET_KEY,
                label: 'Widget for this placement',
            } as unknown as IField;
        }
        return out;
    }, [fieldTypeInfo, mode, placementId]);

    const layouts = useMemo<LayoutField>(
        () => buildFieldEditLayout(schemaForForm, mode),
        [schemaForForm, mode],
    );

    // Combined-multi widgets — registered for the items field type with
    // `multiple: true`. If the parent's currently-chosen widget is among
    // these, the items widget chooser inside the items dialog must lock.
    const combinedFilterStr = useMemo(() => {
        if (!isMultiple || !items) return null;
        return JSON.stringify({ widgetType: 'input', forFieldsOf: `Field__${items.fieldType}`, multiple: true });
    }, [isMultiple, items]);
    const combinedQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        combinedFilterStr ? `/fieldWidgets/types?filter=${encodeURIComponent(combinedFilterStr)}` : undefined,
    );

    // Resolve the parent's input widget. The reference shape varies:
    //  - schema declares `defaultInputWidget` as a string field, so the form
    //    atom stores a hid string after a chooser pick;
    //  - just-loaded fields usually also carry a hid string;
    //  - rare: an inline embedded widget object (legacy/preloaded shape).
    // Resolution chain via `useResolvedWidget`: change-set → saved snapshot
    // → embedded inline shape (passed as fallback) → backend fetch.
    const parentInputRef = field?.defaultInputWidget;
    const parentInputRefHid = parentInputRef ? getHid(parentInputRef as Parameters<typeof getHid>[0]) : '';
    const parentInputRefInline = useMemo<IFieldWidget | undefined>(() => {
        if (parentInputRef && typeof parentInputRef === 'object'
            && 'widgetType' in parentInputRef
            && (parentInputRef as IFieldWidget).widgetType) {
            return parentInputRef as IFieldWidget;
        }
        return undefined;
    }, [parentInputRef]);
    const fetchedParentInputWidget = useConfiguration<IFieldWidget>(
        // Skip fetch for temp hids — those widgets only exist in DesignerSave.
        parentInputRefHid && !parentInputRefInline && !parentInputRefHid.startsWith('__tmp_')
            ? `/fieldWidgets/${parentInputRefHid}`
            : undefined,
    );
    const resolvedInputWidget = useResolvedWidget(
        parentInputRefHid,
        'input',
        parentInputRefInline ?? fetchedParentInputWidget.data ?? undefined,
    );
    const parentInputWidgetTypeHid = useMemo(() => {
        if (resolvedInputWidget?.widgetType) return getHid(resolvedInputWidget.widgetType);
        return null;
    }, [resolvedInputWidget]);

    const lockItemsWidgets = useMemo(() => {
        if (!isMultiple || !parentInputWidgetTypeHid) return false;
        const combinedHids = (combinedQuery.data?.data ?? []).map((wt) => getHid(wt._hid));
        return combinedHids.includes(parentInputWidgetTypeHid);
    }, [isMultiple, parentInputWidgetTypeHid, combinedQuery.data]);

    // PlacementWidgetChooserButton needs `mode` + `placementId` baked in for
    // componentByPath (which only passes IFieldsInputWidgetProps). Memo so
    // the override array identity stays stable across renders.
    const PlacementWidgetButton = useMemo(() => {
        if (!placementId) return null;
        return makePlacementWidgetChooserButton(mode, placementId);
    }, [mode, placementId]);

    const overrides = useMemo<IFormOverrides>(() => ({
        componentByPath: [
            [/^defaultInputWidget$/, InputWidgetChooserButton],
            [/^defaultDisplayWidget$/, DisplayWidgetChooserButton],
            [/^defaultValue$/, DefaultValueOverride],
            ...(PlacementWidgetButton
                ? ([[/^placementWidget$/, PlacementWidgetButton]] as IFormOverrides['componentByPath'])!
                : []),
            ...(isMultiple
                ? ([[/^items$/, ItemsChooserButton]] as IFormOverrides['componentByPath'])!
                : []),
            ...(hasSubFields
                ? ([[/^fields$/, ManageStructureButton]] as IFormOverrides['componentByPath'])!
                : []),
            ...(isReference
                ? ([[/^reference$/, ReferenceChooserButton]] as IFormOverrides['componentByPath'])!
                : []),
        ],
    }), [isMultiple, hasSubFields, isReference, PlacementWidgetButton]);

    const ctxValue = useMemo(() => {
        if (!field) return null;
        return {
            outerFieldHid: hid,
            field,
            previewValue,
            lockWidgets: lockWidgets ?? false,
            lockItemsWidgets,
            resolvedInputWidget,
        };
    }, [hid, field, previewValue, lockWidgets, lockItemsWidgets, resolvedInputWidget]);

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
        // Push the FULL field snapshot — DesignerSave stores snapshots, not
        // patches, and a later push for the same hid replaces an earlier one.
        // Fields not in the editor's allow-list are preserved from `field`.
        // `name` deliberately flows through from `changedValues` so the
        // machine-name widget's auto-slug from a renamed label takes effect;
        // the entity's `fields` record is re-keyed by FormDesignerInner.
        pushChange({
            type: 'field',
            op: {
                kind: 'update',
                hid,
                data: {
                    ...field,
                    ...changedValues,
                    _hid: field._hid,
                    type: 'field',
                    fieldType: field.fieldType,
                    bundle: field.bundle,
                } as IValues,
            },
        });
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
                    // otherwise keep the previous field's atoms.
                    key={`${hid}::${field.fieldType}`}
                />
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
function buildFieldEditLayout(schema: ISchema, mode: 'input' | 'display'): LayoutField {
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
        for (const name of available) slots.push({ slotId, element: hidByName[name] });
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
        for (const name of available) slots.push({ slotId, element: hidByName[name] });
    };

    if (mode === 'display') {
        // Trimmed editor for the DisplayDesigner sidebar: read-only identity,
        // items sub-editor for multiples, display widget only. No structure /
        // reference / advanced sections.
        pushFieldset('identity', 'Identity', IDENTITY_FIELDS_DISPLAY);
        pushFieldset('items', 'Items', ITEMS_FIELDS);
        pushFieldset('widgets', 'Widget', WIDGET_FIELDS_DISPLAY);
    } else {
        pushFieldset('identity', 'Identity', IDENTITY_FIELDS);
        pushFieldset('items', 'Items', ITEMS_FIELDS);
        pushFieldset('structure', 'Structure', STRUCTURE_FIELDS);
        pushFieldset('reference', 'Reference', REFERENCE_FIELDS);
        pushFieldset('widgets', 'Widgets', WIDGET_FIELDS);

        const explicit = new Set<string>([
            ...IDENTITY_FIELDS, ...ITEMS_FIELDS, ...STRUCTURE_FIELDS,
            ...REFERENCE_FIELDS, ...WIDGET_FIELDS,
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
