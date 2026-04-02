import type { IMenu, ISchema, IValues } from 'herp-types';
import { useCallback, useEffect, useRef } from 'react';
import { Box, Typography } from '@mui/material';
import { getUntrackedObject } from 'react-tracked';
import type { FormActionRef, FormError } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';

export default function MenuDesignerSidebarMenuEdit() {
    const { menus, selectedMenuId, menuSchema, menuErrors, newMenuIds } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const menu = menus.find(m => m._hid === selectedMenuId);
    const menuHid = menu?._hid?.toString() ?? null;

    const handleErrors = useCallback((errors: FormError[]) => {
        if (!menuHid) return;
        dispatch({
            type: "MENU_SET_ERRORS",
            id: menuHid,
            errors,
        });
    }, [dispatch, menuHid]);

    const isNewMenu = menuHid ? newMenuIds.includes(menuHid) : false;

    // Validate on mount for existing menus (show errors immediately).
    // Skip for newly created menus (clean form). Mark seen on unmount
    // so next visit validates.
    const menuHidRef = useRef(menuHid);
    const isNewMenuRef = useRef(isNewMenu);
    useEffect(() => {
        menuHidRef.current = menuHid;
        isNewMenuRef.current = isNewMenu;
    });
    useEffect(() => {
        if (!isNewMenu && actionRef.current) {
            actionRef.current.validate();
        }
        return () => {
            if (menuHidRef.current && isNewMenuRef.current) {
                if (actionRef.current) {
                    const errors = actionRef.current.validateSync();
                    dispatch({ type: "MENU_SET_ERRORS", id: menuHidRef.current, errors });
                }
                dispatch({ type: "MENU_MARK_SEEN", id: menuHidRef.current });
            }
        };
    }, [menuHid]); // eslint-disable-line react-hooks/exhaustive-deps

    if (!menu || !menuSchema) return null;

    const untrackedSchema = getUntrackedObject(menuSchema);
    const schema = untrackedSchema ?? menuSchema;

    // Remove system fields and parent (managed via DnD) from schema
    const schemaForForm: ISchema = { ...schema };
    delete schemaForForm._hid;
    delete schemaForForm.type;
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
                onErrors={handleErrors}
                actionRef={actionRef}
                allowDataInput
            />
        </Box>
    );
}
