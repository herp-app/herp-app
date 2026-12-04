import type { IMenu, ISchema, IValues } from 'herp-types';
import { Text } from "herp-ui";
import { useCallback, useEffect, useRef } from 'react';
import { Box } from '@mui/material';
import type { FormActionRef, FormError } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import schemaWithoutFeature from '../../../../utils/schemaWithoutFeature';
import u from "../../../../ui/layout/utils.module.css";

/**
 * @file Menu designer sidebar that edits the selected menu. Its form shows every field of the menu
 * schema, but not the ones the designer keeps itself and not `feature`.
 */

export default function MenuDesignerSidebarMenuEdit() {
    const { menus, selectedMenuId, menuSchema, menuErrors, newMenuIds } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const menu = menus.find(m => m._hid === selectedMenuId);
    const menuHid = getHid(menu?._hid) || null;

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

    const schema = menuSchema;

    // Remove system fields and parent (managed via DnD) from schema. The copy also has no
    // `feature`, so the form shows no input for it. A delivery or the yml sets it, and a save
    // never changes it: the field is protected and an update keeps the stored value.
    const schemaForForm: ISchema = schemaWithoutFeature(schema);
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.parent;
    delete schemaForForm.weight;
    delete schemaForForm.hiddenInLeftSidebar;

    const values = menu;

    const handleChange = (changedValues: IValues) => {
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "MENU_UPDATE",
            id: getHid(menu._hid),
            menu: updates as Partial<IMenu>,
        });
    };

    return (
        <Box>
            <Text className={u.mb1} variant="subtitle2">
                <T>Menu Item Settings</T>
            </Text>
            <Form
                key={getHid(menu._hid)}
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
