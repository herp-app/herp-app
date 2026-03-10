import type { IMenu, ISchema, IValues } from 'herp-types';
import { useRef } from 'react';
import { Box, Divider, Typography } from '@mui/material';
import { getUntrackedObject } from 'react-tracked';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';

export default function MenuDesignerSidebarPersonaEdit() {
    const { personas, menus, selectedPersonaId, personaSchema, menuSchema } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const rootActionRef = useRef<FormActionRef>(null);

    const persona = personas.find(p => p._hid === selectedPersonaId);
    if (!persona || !personaSchema) return null;

    const untrackedSchema = getUntrackedObject(personaSchema);
    const schema = untrackedSchema ?? personaSchema;

    // Remove system fields from schema - they are managed internally
    const schemaForForm: ISchema = { ...schema };
    delete schemaForForm._hid;
    delete schemaForForm.type;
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

    // Root menu action form
    const rootMenu = menus.find(m => m._hid === persona.primaryMenu?.toString());
    const untrackedMenuSchema = menuSchema ? getUntrackedObject(menuSchema) ?? menuSchema : null;
    const actionSchema: ISchema | null = untrackedMenuSchema?.action
        ? { action: untrackedMenuSchema.action }
        : null;

    const untrackedRootMenu = rootMenu ? getUntrackedObject(rootMenu) ?? rootMenu : null;

    const handleRootMenuChange = (changedValues: IValues) => {
        if (!rootMenu) return;
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "MENU_UPDATE",
            id: rootMenu._hid.toString(),
            menu: updates as Partial<IMenu>,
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

            {rootMenu && actionSchema && (
                <>
                    <Divider sx={{ my: 2 }} />
                    <Typography variant="subtitle2" sx={{ mb: 1 }}>
                        <T>Default Action</T>
                    </Typography>
                    <Form
                        key={rootMenu._hid.toString()}
                        schema={actionSchema}
                        name="rootMenuAction"
                        hid={rootMenu._hid}
                        values={untrackedRootMenu as unknown as IValues}
                        onChange={handleRootMenuChange}
                        actionRef={rootActionRef}
                    />
                </>
            )}
        </Box>
    );
}
