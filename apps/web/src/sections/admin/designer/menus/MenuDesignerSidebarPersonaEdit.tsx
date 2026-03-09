import type { ISchema, IValues } from 'herp-types';
import { useRef } from 'react';
import { Box, Typography } from '@mui/material';
import { getUntrackedObject } from 'react-tracked';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';

export default function MenuDesignerSidebarPersonaEdit() {
    const { personas, selectedPersonaId, personaSchema } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const persona = personas.find(p => p._hid === selectedPersonaId);
    if (!persona || !personaSchema) return null;

    const untrackedSchema = getUntrackedObject(personaSchema);
    const schema = untrackedSchema ?? personaSchema;

    // Remove system fields from schema - they are managed internally
    const schemaForForm: ISchema = { ...schema };
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.name;
    delete schemaForForm.primaryMenu;
    delete schemaForForm.weight;

    const untrackedValues = getUntrackedObject(persona);
    const values = untrackedValues ?? persona;

    const handleChange = (changedValues: IValues) => {
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "PERSONA_UPDATE",
            id: persona._hid.toString(),
            persona: updates,
        });
    };

    return (
        <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
                <T>Persona Settings</T>
            </Typography>
            <Form
                key={persona._hid.toString()}
                schema={schemaForForm}
                name="personaEdit"
                hid={persona._hid}
                values={values}
                onChange={handleChange}
                actionRef={actionRef}
            />
        </Box>
    );
}
