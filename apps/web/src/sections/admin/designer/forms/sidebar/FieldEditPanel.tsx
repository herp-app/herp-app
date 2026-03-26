import type { IField, ISchema, IValues, LayoutField } from 'herp-types';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import { Box, Divider, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useMemo, useRef } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Form from '../../../../../components/forms/Form';
import T from '../../../../../components/translation/Translation';
import { getHid } from '../../../../../utils/helper';
import useContent from '../../../../../utils/useContent';
import { useFormDesignerState, useFormDesignerDispatch, type IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import { InputWidgetChooser, DisplayWidgetChooser, WidgetChooserFieldContext, WidgetChooserLockedContext } from '../WidgetChooser';
import type { WidgetTypeEntry } from '../WidgetPreview';
import EnumerationItemsEditor from '../fieldDesignerWidgets/EnumerationItemsEditor';
import ReferenceEditor from '../fieldDesignerWidgets/ReferenceEditor';

export default function FieldEditPanel() {
    const { editFieldById, elements, fieldTypes, subSlotAssignments, widgets } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const fieldToEdit = elements.find(e => e.id === editFieldById);
    const schemaLoaded = fieldToEdit
        ? fieldTypes.find(ft => ft.fieldType === fieldToEdit.configuration.fieldType)
        : undefined;

    const untrackedSchema = schemaLoaded ? getUntrackedObject(schemaLoaded.schema) : undefined;
    const schema = untrackedSchema ? untrackedSchema : schemaLoaded?.schema;

    const untrackedValues = fieldToEdit ? getUntrackedObject(fieldToEdit.configuration) : undefined;
    const values = untrackedValues ? untrackedValues : fieldToEdit?.configuration;

    // For multiple fields: find the items child element for inline editing
    const isMultiple = fieldToEdit?.configuration?.fieldType === 'multiple';
    const itemsElement = useMemo(() => {
        if (!isMultiple || !fieldToEdit) return undefined;
        const fieldHid = fieldToEdit.configuration._hid.toString();
        const itemsSlot = subSlotAssignments[fieldHid]?.['items'];
        const itemsId = itemsSlot?.[0];
        return itemsId ? elements.find(e => e.id === itemsId) : undefined;
    }, [isMultiple, fieldToEdit, subSlotAssignments, elements]);

    // Find parent multiple element (when editing items field directly)
    const parentMultipleElement = useMemo(() => {
        if (!fieldToEdit?.parent) return undefined;
        const parentElem = elements.find(
            e => e.configuration._hid.toString() === fieldToEdit.parent || e.id === fieldToEdit.parent
        );
        return parentElem?.configuration?.fieldType === 'multiple' ? parentElem : undefined;
    }, [fieldToEdit, elements]);
    const isChildOfMultiple = !!parentMultipleElement;

    // Get the parent multiple field's current widget type HID.
    // When editing the multiple field itself: read from its own widget.
    // When editing the items field directly: read from the parent multiple's widget.
    const parentMultipleId = isMultiple ? fieldToEdit?.id : parentMultipleElement?.id;
    const parentMultipleWidget = parentMultipleId ? widgets[`${parentMultipleId}:input`] : undefined;
    const parentMultipleWidgetTypeHid = parentMultipleWidget?.widgetType
        ? getHid(parentMultipleWidget.widgetType)
        : null;

    // Fetch combined (multiple:true) widget types for the relevant items field type.
    // Used to determine if the parent's current widget locks the items field.
    const relevantItemsFieldType = isMultiple
        ? itemsElement?.configuration?.fieldType                  // editing the multiple field
        : isChildOfMultiple
            ? fieldToEdit?.configuration?.fieldType               // editing the items field directly
            : undefined;
    const { data: combinedWidgetTypesResponse } = useContent<WidgetTypeEntry>(
        '/fieldWidgets/types',
        relevantItemsFieldType ? {
            filter: { widgetType: 'input', forFieldsOf: `Field__${relevantItemsFieldType}`, multiple: true } as any,
        } : undefined,
    );
    const isCombinedWidgetActive = useMemo(() => {
        if (!parentMultipleWidgetTypeHid) return false;
        const combinedHids = (combinedWidgetTypesResponse?.data ?? []).map((wt: WidgetTypeEntry) => getHid(wt._hid));
        return combinedHids.includes(parentMultipleWidgetTypeHid);
    }, [parentMultipleWidgetTypeHid, combinedWidgetTypesResponse]);

    const isEnumeration = fieldToEdit?.configuration?.fieldType === 'enumeration';
    const isReference = fieldToEdit?.configuration?.fieldType === 'reference';

    const fieldEditOverrides: IFormOverrides = useMemo(() => ({
        componentByPath: [
            [/^defaultInputWidget$/, InputWidgetChooser],
            [/^defaultDisplayWidget$/, DisplayWidgetChooser],
            ...(isEnumeration ? [[/^items$/, EnumerationItemsEditor] as [RegExp, typeof EnumerationItemsEditor]] : []),
            ...(isReference ? [[/^reference$/, ReferenceEditor] as [RegExp, typeof ReferenceEditor]] : []),
        ],
    }), [isEnumeration, isReference]);

    // ── Early returns (after all hooks) ──────────────────────────────────

    if (!fieldToEdit) {
        return <>This field {editFieldById} is not in the elements list</>;
    }
    if (!schemaLoaded) {
        return <>No schema was found for {editFieldById}</>;
    }
    if (!schema || !values) {
        return <>This field {editFieldById} has no schema to use</>;
    }

    // ── Derived data (safe after early returns) ──────────────────────────

    const hiddenFields = ['_hid', 'type', 'fieldType', 'protected', 'forbidden'];
    if (fieldToEdit.configuration.fieldType === 'document' || fieldToEdit.configuration.fieldType === 'block') {
        hiddenFields.push('fields');
    }
    if (fieldToEdit.configuration.fieldType === 'multiple') {
        hiddenFields.push('items');
    }
    const schemaForForm: ISchema = {};
    for (const [key, field] of Object.entries(schema)) {
        if (!hiddenFields.includes(key)) {
            schemaForForm[key] = field;
        }
    }

    const fieldEditLayout = buildFieldEditLayout(schemaForForm);

    const handleChange = (changedValues: IValues) => {
        const config = changedValues as IField;
        dispatch({
            type: 'FIELD_CONFIG_UPDATE',
            id: fieldToEdit.id,
            configuration: {
                ...config,
                fieldType: values.fieldType,
                bundle: values.bundle,
                type: 'field',
            },
        });
    };

    return (
        <Box>
            <Box display="flex" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                <Typography variant="subtitle1">{schemaLoaded.label}</Typography>
                <IconButton size="small" onClick={() => dispatch({ type: 'CLOSE_EDIT_FIELD' })}>
                    <CloseIcon />
                </IconButton>
            </Box>
            <WidgetChooserLockedContext.Provider value={isChildOfMultiple && isCombinedWidgetActive}>
                <Form
                    hid="fieldEdit"
                    values={values}
                    key={fieldToEdit.id}
                    name="fieldEdit"
                    schema={schemaForForm}
                    layouts={fieldEditLayout}
                    actionRef={actionRef}
                    onChange={handleChange}
                    overrides={fieldEditOverrides}
                />
            </WidgetChooserLockedContext.Provider>

            {/* Items field settings (inline for multiple fields) */}
            {isMultiple && itemsElement && (
                <ItemsFieldEditSection
                    itemsElement={itemsElement}
                    fieldTypes={fieldTypes}
                    dispatch={dispatch}
                    isLockedByCombinedWidget={isCombinedWidgetActive}
                />
            )}
        </Box>
    );
}

// ── Items Field Edit Section (inline within multiple field edit) ──────

function ItemsFieldEditSection({ itemsElement, fieldTypes, dispatch, isLockedByCombinedWidget }: {
    itemsElement: IFormDesignerFieldConfiguration;
    fieldTypes: ReturnType<typeof useFormDesignerState>['fieldTypes'];
    dispatch: ReturnType<typeof useFormDesignerDispatch>;
    isLockedByCombinedWidget: boolean;
}) {
    const actionRef = useRef<FormActionRef>(null);
    const element = itemsElement;
    const itemsSchemaLoaded = fieldTypes.find(ft => ft.fieldType === element.configuration.fieldType);

    const untrackedSchema = getUntrackedObject(itemsSchemaLoaded?.schema);
    const schema = untrackedSchema ? untrackedSchema : itemsSchemaLoaded?.schema;

    const untrackedValues = getUntrackedObject(element.configuration);
    const values = untrackedValues ? untrackedValues : element.configuration;

    const isEnumeration = element.configuration.fieldType === 'enumeration';
    const isReference = element.configuration.fieldType === 'reference';

    const hiddenFields = ['_hid', 'type', 'fieldType', 'protected', 'forbidden'];
    if (element.configuration.fieldType === 'document' || element.configuration.fieldType === 'block') {
        hiddenFields.push('fields');
    }

    const schemaForForm: ISchema = useMemo(() => {
        if (!schema) return {};
        const result: ISchema = {};
        for (const [key, field] of Object.entries(schema)) {
            if (!hiddenFields.includes(key)) {
                result[key] = field;
            }
        }
        return result;
    }, [schema]);

    const fieldEditLayout: LayoutField = useMemo(() => buildFieldEditLayout(schemaForForm), [schemaForForm]);

    // Wrap widget choosers in WidgetChooserFieldContext so they operate on the items field
    const overrides: IFormOverrides = useMemo(() => ({
        componentByPath: [
            [/^defaultInputWidget$/, InputWidgetChooser],
            [/^defaultDisplayWidget$/, DisplayWidgetChooser],
            ...(isEnumeration ? [[/^items$/, EnumerationItemsEditor] as [RegExp, typeof EnumerationItemsEditor]] : []),
            ...(isReference ? [[/^reference$/, ReferenceEditor] as [RegExp, typeof ReferenceEditor]] : []),
        ],
    }), [isEnumeration, isReference]);

    const handleChange = (changedValues: IValues) => {
        const config = changedValues as IField;
        dispatch({
            type: 'FIELD_CONFIG_UPDATE',
            id: element.id,
            configuration: {
                ...config,
                fieldType: values.fieldType,
                bundle: values.bundle,
                type: 'field',
            },
        });
    };

    if (!schema) return null;

    return (
        <>
            <Divider sx={{ my: 2 }} />
            <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>
                <T>Items Field</T>
                {itemsSchemaLoaded && (
                    <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.disabled' }}>
                        ({itemsSchemaLoaded.label})
                    </Typography>
                )}
            </Typography>
            <WidgetChooserLockedContext.Provider value={isLockedByCombinedWidget}>
                <WidgetChooserFieldContext.Provider value={element.id}>
                    <Form
                        hid="itemsFieldEdit"
                        values={values}
                        key={element.id}
                        name="itemsFieldEdit"
                        schema={schemaForForm}
                        layouts={fieldEditLayout}
                        actionRef={actionRef}
                        onChange={handleChange}
                        overrides={overrides}
                    />
                </WidgetChooserFieldContext.Provider>
            </WidgetChooserLockedContext.Provider>
        </>
    );
}

// ── Field Edit Layout Builder ────────────────────────────────────────

const FIELDSETS: Array<{
    label: string;
    fields: string[];
}> = [
    {
        label: 'General',
        fields: ['label', 'description', 'reference', 'items', 'defaultInputWidget', 'defaultDisplayWidget'],
    },
    {
        label: 'Advanced',
        fields: ['name', 'bundle', 'defaultValue', 'optional', 'options', 'unique'],
    },
];

function buildFieldEditLayout(schema: ISchema): LayoutField {
    // Collect all field HIDs by name
    const hidByName: Record<string, string> = {};
    for (const [name, field] of Object.entries(schema)) {
        if (field._hid) {
            hidByName[name] = typeof field._hid === 'string' ? field._hid : field._hid.toString();
        }
    }

    const slots: Array<{ slotId: string; element: string }> = [];
    const elements: Array<any> = [];

    // Build fieldset elements
    for (const fieldset of FIELDSETS) {
        const slotId = `fieldset-${fieldset.label.toLowerCase().replace(/\s+/g, '-')}`;
        const availableFields = fieldset.fields.filter(f => hidByName[f]);
        if (availableFields.length === 0) continue;

        elements.push({
            fieldset: {
                id: slotId,
                props: {
                    label: fieldset.label,
                    region: {
                        id: `region-${slotId}`,
                        layout: 'stack' as const,
                        gap: 'sm' as const,
                        elements: [{ slot: { id: slotId } }],
                    },
                },
            },
        });

        for (const fieldName of availableFields) {
            slots.push({ slotId, element: hidByName[fieldName] });
        }
    }

    // Remaining fields not in any fieldset go into a catch-all slot
    const assignedFields = new Set(FIELDSETS.flatMap(fs => fs.fields));
    const remainingFields = Object.keys(schema).filter(f => !assignedFields.has(f) && hidByName[f]);
    if (remainingFields.length > 0) {
        const slotId = 'remaining';
        elements.push({ slot: { id: slotId } });
        for (const fieldName of remainingFields) {
            slots.push({ slotId, element: hidByName[fieldName] });
        }
    }

    return [{
        layout: {
            type: 'layout',
            bundle: '',
            name: 'fieldEditLayout',
            label: 'Field Edit Layout',
            root: {
                id: 'root',
                layout: 'stack',
                gap: 'md',
                elements,
            },
        },
        slots,
    }];
}
