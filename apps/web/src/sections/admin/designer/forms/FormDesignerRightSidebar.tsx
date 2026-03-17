import type { IField, ISchema, IValues, LayoutField } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../components/forms/FormInterfaces';
import { Box, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useMemo, useRef } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import { useFormDesignerState, useFormDesignerDispatch } from './FormDesignerContext';
import LayoutDesignerElementSettings from '../layouts/LayoutDesignerElementSettings';
import SubLayoutContextBridge from './fieldDesignerWidgets/SubLayoutContextBridge';
import { InputWidgetChooser, DisplayWidgetChooser } from './WidgetChooser';
import EnumerationItemsEditor from './fieldDesignerWidgets/EnumerationItemsEditor';

export default function FormDesignerRightSidebar() {
    const { selectedPath, editFieldById, activeSubLayout } = useFormDesignerState();

    // Field edit takes priority
    if (editFieldById) {
        return <FieldEditPanel />;
    }

    // Layout element selected
    if (selectedPath) {
        const settings = (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', fontWeight: 600, textTransform: 'uppercase' }}>
                    <T>Element Settings</T>
                </Typography>
                <LayoutDesignerElementSettings />
            </Box>
        );

        // Wrap in sub-layout context bridge when editing a sub-layout element
        if (activeSubLayout) {
            return (
                <SubLayoutContextBridge fieldHid={activeSubLayout}>
                    {settings}
                </SubLayoutContextBridge>
            );
        }

        return settings;
    }

    // Nothing selected
    return (
        <Box sx={{ p: 1, color: 'text.secondary' }}>
            <Typography variant="body2">
                <T>Select an element or field to edit its settings.</T>
            </Typography>
        </Box>
    );
}

// ── Field Edit Panel ──────────────────────────────────────────────────

function FieldEditPanel() {
    const { editFieldById, elements, fieldTypes } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const fieldToEdit = elements.find(e => e.id === editFieldById);
    if (!fieldToEdit) {
        return <>This field {editFieldById} is not in the elements list</>;
    }

    const schemaLoaded = fieldTypes.find(ft => ft.fieldType === fieldToEdit.configuration.fieldType);
    if (!schemaLoaded) {
        return <>No schema was found for {editFieldById}</>;
    }

    const untrackedSchema = getUntrackedObject(schemaLoaded.schema);
    let schema = untrackedSchema ? untrackedSchema : schemaLoaded.schema;

    const untrackedValues = getUntrackedObject(fieldToEdit.configuration);
    const values = untrackedValues ? untrackedValues : fieldToEdit.configuration;

    if (!schema) {
        return <>This field {editFieldById} has no schema to use</>;
    }

    const hiddenFields = ['_hid', 'type', 'fieldType', 'protected', 'forbidden'];
    if (fieldToEdit.configuration.fieldType === 'document') {
        hiddenFields.push('fields');
    }

    const schemaForForm: ISchema = {};
    for (const [key, field] of Object.entries(schema)) {
        if (!hiddenFields.includes(key)) {
            schemaForForm[key] = field;
        }
    }

    const fieldEditLayout: LayoutField = useMemo(() => buildFieldEditLayout(schemaForForm), [schemaForForm]);

    const isEnumeration = fieldToEdit.configuration.fieldType === 'enumeration';

    const fieldEditOverrides: IFormOverrides = useMemo(() => ({
        componentByPath: [
            [/^defaultInputWidget$/, InputWidgetChooser],
            [/^defaultDisplayWidget$/, DisplayWidgetChooser],
            ...(isEnumeration ? [[/^items$/, EnumerationItemsEditor] as [RegExp, typeof EnumerationItemsEditor]] : []),
        ],
    }), [isEnumeration]);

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
        </Box>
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
