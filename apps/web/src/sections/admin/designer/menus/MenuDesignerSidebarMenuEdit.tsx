import type { IMenu, ISchema, IValues } from 'herp-types';
import { useRef } from 'react';
import { Box, Typography } from '@mui/material';
import { getUntrackedObject } from 'react-tracked';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';

export default function MenuDesignerSidebarMenuEdit() {
    const { menus, selectedMenuId, menuSchema } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const menu = menus.find(m => m._hid === selectedMenuId);
    if (!menu || !menuSchema) return null;

    const untrackedSchema = getUntrackedObject(menuSchema);
    const schema = untrackedSchema ?? menuSchema;

    // Remove system fields and parent (managed via DnD) from schema
    const schemaForForm: ISchema = { ...schema };
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.name;
    delete schemaForForm.parent;
    delete schemaForForm.weight;
    delete schemaForForm.hiddenInLeftSidebar;

    const untrackedValues = getUntrackedObject(menu);
    const values = untrackedValues ?? menu;

    const handleChange = (changedValues: IValues) => {
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "MENU_UPDATE",
            id: menu._hid.toString(),
            menu: updates as Partial<IMenu>,
        });
    };

    return (
        <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>
                <T>Menu Item Settings</T>
            </Typography>
            <Form
                key={menu._hid.toString()}
                schema={schemaForForm}
                name="menuEdit"
                hid={menu._hid}
                values={values as unknown as IValues}
                onChange={handleChange}
                actionRef={actionRef}
            />
        </Box>
    );
}
