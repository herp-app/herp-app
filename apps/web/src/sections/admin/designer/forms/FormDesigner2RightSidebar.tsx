import type { IField, IValues } from 'herp-types';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { Box, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useRef } from 'react';
import { getUntrackedObject } from 'react-tracked';
import Form from '../../../../components/forms/Form';
import T from '../../../../components/translation/Translation';
import { useFormDesigner2State, useFormDesigner2Dispatch } from './FormDesigner2Context';
import LayoutDesigner2ElementSettings from '../layouts2/LayoutDesigner2ElementSettings';
import SubLayoutContextBridge from './fieldDesignerWidgets/SubLayoutContextBridge';

export default function FormDesigner2RightSidebar() {
    const { selectedPath, editFieldById, activeSubLayout } = useFormDesigner2State();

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
                <LayoutDesigner2ElementSettings />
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
    const { editFieldById, elements, fieldTypes } = useFormDesigner2State();
    const dispatch = useFormDesigner2Dispatch();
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

    let schemaForForm = { ...schema };
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.bundle;
    delete schemaForForm.fieldType;

    if (fieldToEdit.configuration.fieldType === 'document') {
        delete schemaForForm.fields;
    }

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
                actionRef={actionRef}
                onChange={handleChange}
            />
        </Box>
    );
}
