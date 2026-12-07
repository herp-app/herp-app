import type { IMenu, ISchema, IValues } from 'herp-types';
import { Divider, Text } from "herp-ui";
import { useRef } from 'react';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import Form from '../../../../components/forms/Form';
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import schemaWithoutFeature from '../../../../utils/schemaWithoutFeature';
import u from "../../../../ui/layout/utils.module.css";
import styles from './MenuDesignerSidebar.module.css';

/**
 * @file Menu designer sidebar that edits the selected persona and its root menu. The persona form
 * shows every field of the persona schema, but not the ones the designer keeps itself and not
 * `feature`. Built on herp-ui (handover 10.10).
 */

export default function MenuDesignerSidebarPersonaEdit() {
    const { personas, menus, selectedPersonaId, personaSchema, menuSchema } = useMenuDesignerState();
    const dispatch = useMenuDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);
    const rootActionRef = useRef<FormActionRef>(null);

    const persona = personas.find(p => p._hid === selectedPersonaId);
    if (!persona || !personaSchema) return null;

    const schema = personaSchema;

    // Remove system fields from schema - they are managed internally. The copy also has no
    // `feature`, so the form shows no input for it. A delivery or the yml sets it, and a save
    // never changes it: the field is protected and an update keeps the stored value.
    const schemaForForm: ISchema = schemaWithoutFeature(schema);
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.primaryMenu;
    delete schemaForForm.weight;

    const values = persona;

    const handleChange = (changedValues: IValues) => {
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "PERSONA_UPDATE",
            id: getHid(persona._hid),
            persona: updates,
        });
    };

    // Root menu action form
    const rootMenu = menus.find(m => m._hid === persona.primaryMenu?.toString());
    const actionSchema: ISchema | null = menuSchema?.action
        ? { action: menuSchema.action }
        : null;

    const handleRootMenuChange = (changedValues: IValues) => {
        if (!rootMenu) return;
        const { _hid, ...updates } = changedValues;
        dispatch({
            type: "MENU_UPDATE",
            id: getHid(rootMenu._hid),
            menu: updates as Partial<IMenu>,
        });
    };

    return (
        <div>
            <Text className={u.mb1} variant="subtitle2">
                <T>Persona Settings</T>
            </Text>
            <Form
                key={getHid(persona._hid)}
                schema={schemaForForm}
                name="personaEdit"
                hid={persona._hid}
                values={values}
                onChange={handleChange}
                actionRef={actionRef}
            />

            {rootMenu && actionSchema && (
                <>
                    <Divider className={styles.sectionDivider} />
                    <Text className={u.mb1} variant="subtitle2">
                        <T>Default Action</T>
                    </Text>
                    <Form
                        key={getHid(rootMenu._hid)}
                        schema={actionSchema}
                        name="rootMenuAction"
                        hid={rootMenu._hid}
                        values={rootMenu as unknown as IValues}
                        onChange={handleRootMenuChange}
                        actionRef={rootActionRef}
                    />
                </>
            )}
        </div>
    );
}
