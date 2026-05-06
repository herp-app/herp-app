import type { IField, IFieldMultiple, IFieldTypeInformation, IFieldWidget, IListResponse, ILayoutElement, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import type { IFormOverrides } from '../../../../components/forms/FormInterfaces';
import { useMemo } from 'react';
import { Box, Typography } from '@mui/material';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';
import { useChange, useDesignerSave, useSavedSnapshot } from './DesignerSave';
import { FieldEditContext, InputWidgetChooserButton, DisplayWidgetChooserButton } from './WidgetChooserButton';
import ItemsChooserButton from './ItemsChooserButton';
import DefaultValueOverride from './DefaultValueOverride';
import type { WidgetTypeEntry } from '../forms/WidgetPreview';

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
    /** When true, widget chooser buttons in this editor render as disabled
     *  with a lock icon. Set by a parent multiple-field whose chosen widget
     *  is a combined-multi (it owns rendering for the items widget). */
    lockWidgets?: boolean;
}

// Subset of field-settings that the editor surfaces. Mirrors the legacy
// FieldEditPanel's `FIELDSETS` flattened.
const ALLOWED_FIELDS = [
    'label', 'description', 'reference', 'items', 'format',
    'defaultInputWidget', 'defaultDisplayWidget',
    'name', 'bundle', 'defaultValue', 'optional', 'options', 'unique',
] as const;

// Hardcoded fieldset layout. Identity / Items / Widgets are rendered as
// fieldsets, in that order; everything else lands in a collapsed "Advanced"
// section. Empty groups (no matching schema fields) are skipped.
const IDENTITY_FIELDS = ['label', 'description', 'name', 'bundle'];
const ITEMS_FIELDS = ['items'];
const WIDGET_FIELDS = ['defaultInputWidget', 'defaultDisplayWidget'];

export default function FieldEdit({ hid, field: fieldProp, previewValue, lockWidgets }: FieldEditProps) {
    const { pushChange } = useDesignerSave();

    // Skip backend fetches for tempHids and just-saved sim/synthetic hids —
    // those fields exist only in DesignerSave (pending changes or saved
    // snapshot), and a `/fields/<...>` lookup would 500/404.
    const isTempHid = !fieldProp && hid.startsWith('__tmp_');
    const isSimHid = !fieldProp && hid.startsWith('__sim_');
    const fieldQuery = useConfiguration<IField>(
        fieldProp || isTempHid || isSimHid ? undefined : `/fields/${hid}`,
    );
    const savedField = useSavedSnapshot<IField>('field', hid);
    const loadedField = fieldProp ?? fieldQuery.data ?? (savedField as IField | undefined);

    // Live merged field — preloaded data + any pending DesignerSave change.
    // Lets the editor reflect type/widget changes pushed via children
    // (e.g. items-fieldType picker) without waiting for a save+reload. New
    // fields (create-op only, no loadedField) source the field entirely from
    // the change op.
    const fieldChange = useChange('field', hid);
    const field = useMemo<IField | undefined>(() => {
        if (fieldChange?.kind === 'create') {
            return { ...(fieldChange.data as IField), _hid: fieldChange.tempHid };
        }
        if (!loadedField) return undefined;
        if (fieldChange?.kind !== 'update') return { ...loadedField, _hid: hid } as IField;
        return { ...loadedField, ...(fieldChange.data as Partial<IField>), _hid: hid } as IField;
    }, [loadedField, fieldChange, hid]);

    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    const fieldTypes = fieldTypesQuery.data ?? [];
    const fieldTypeInfo = useMemo<IFieldTypeInformation | undefined>(() => {
        if (!field) return undefined;
        return fieldTypes.find((ft) => ft.fieldType === field.fieldType);
    }, [field, fieldTypes]);

    const isMultiple = field?.fieldType === 'multiple';
    const items: IField | undefined = isMultiple ? (field as IFieldMultiple).items : undefined;

    const schemaForForm = useMemo<ISchema>(() => {
        if (!fieldTypeInfo?.schema) return {};
        const allow = new Set<string>(ALLOWED_FIELDS);
        const out: ISchema = {};
        for (const [k, sub] of Object.entries(fieldTypeInfo.schema)) {
            if (allow.has(k)) out[k] = sub;
        }
        return out;
    }, [fieldTypeInfo]);

    const layouts = useMemo<LayoutField>(
        () => buildFieldEditLayout(schemaForForm),
        [schemaForForm],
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
    // Resolution chain: inline > DesignerSave change op (covers temp hids
    // from new widgets) > backend fetch (existing widgets only).
    const parentInputRef = field?.defaultInputWidget;
    const parentInputRefHid = parentInputRef ? getHid(parentInputRef as Parameters<typeof getHid>[0]) : '';
    const parentInputRefHasInlineType = !!parentInputRef
        && typeof parentInputRef === 'object'
        && 'widgetType' in parentInputRef
        && !!(parentInputRef as IFieldWidget).widgetType;
    const inputWidgetChange = useChange('inputWidget', parentInputRefHid);
    const fetchedParentInputWidget = useConfiguration<IFieldWidget>(
        // Skip fetch for temp hids — those widgets only exist in DesignerSave.
        parentInputRefHid && !parentInputRefHasInlineType && !parentInputRefHid.startsWith('__tmp_')
            ? `/fieldWidgets/${parentInputRefHid}`
            : undefined,
    );
    const resolvedInputWidget = useMemo<IFieldWidget | undefined>(() => {
        if (parentInputRefHasInlineType) return parentInputRef as IFieldWidget;
        if (inputWidgetChange?.kind === 'create') {
            return { ...(inputWidgetChange.data as object), _hid: inputWidgetChange.tempHid } as IFieldWidget;
        }
        if (inputWidgetChange?.kind === 'update') {
            return { ...(inputWidgetChange.data as object), _hid: inputWidgetChange.hid } as IFieldWidget;
        }
        if (fetchedParentInputWidget.data) return fetchedParentInputWidget.data;
        return undefined;
    }, [parentInputRef, parentInputRefHasInlineType, inputWidgetChange, fetchedParentInputWidget.data]);
    const parentInputWidgetTypeHid = useMemo(() => {
        if (resolvedInputWidget?.widgetType) return getHid(resolvedInputWidget.widgetType);
        return null;
    }, [resolvedInputWidget]);

    const lockItemsWidgets = useMemo(() => {
        if (!isMultiple || !parentInputWidgetTypeHid) return false;
        const combinedHids = (combinedQuery.data?.data ?? []).map((wt) => getHid(wt._hid));
        return combinedHids.includes(parentInputWidgetTypeHid);
    }, [isMultiple, parentInputWidgetTypeHid, combinedQuery.data]);

    const overrides = useMemo<IFormOverrides>(() => ({
        componentByPath: [
            [/^defaultInputWidget$/, InputWidgetChooserButton],
            [/^defaultDisplayWidget$/, DisplayWidgetChooserButton],
            [/^defaultValue$/, DefaultValueOverride],
            ...(isMultiple
                ? ([[/^items$/, ItemsChooserButton]] as IFormOverrides['componentByPath'])!
                : []),
        ],
    }), [isMultiple]);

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
function buildFieldEditLayout(schema: ISchema): LayoutField {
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

    pushFieldset('identity', 'Identity', IDENTITY_FIELDS);
    pushFieldset('items', 'Items', ITEMS_FIELDS);
    pushFieldset('widgets', 'Widgets', WIDGET_FIELDS);

    const explicit = new Set<string>([...IDENTITY_FIELDS, ...ITEMS_FIELDS, ...WIDGET_FIELDS]);
    const advancedNames = Object.keys(schema).filter((n) => !explicit.has(n) && hidByName[n]);
    pushCollapse('advanced', 'Advanced', advancedNames);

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
