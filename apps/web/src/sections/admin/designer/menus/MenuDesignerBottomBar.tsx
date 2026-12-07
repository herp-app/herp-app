import type { IMenu, IMenuAction, IPersona } from 'herp-types';
import { Chip, Icon } from "herp-ui";
import { useMenuDesignerDispatch, useMenuDesignerState } from './MenuDesignerContext';
import T from '../../../../components/translation/Translation';
import { getHid } from '../../../../utils/helper';
import { DeleteDropZone } from '../_shared/frame/DeleteDropZone';
import styles from './MenuDesignerBottomBar.module.css';

/**
 * @file Bottom bar of the menu designer: add menu, action or persona (kit Chips), and the shared
 * delete drop zone. Built on herp-ui (handover 10.10).
 */

export default function MenuDesignerBottomBar() {
    const dispatch = useMenuDesignerDispatch();
    const { selectedPersonaId, selectedMenuId, personas, menus } = useMenuDesignerState();

    const nextNumber = (baseLabel: string, items: Array<{ label?: string }>) => {
        let n = 1;
        const existing = new Set(items.map(i => i.label));
        while (existing.has(`${baseLabel} ${n}`)) n++;
        return n;
    };

    const addNewMenu = () => {
        const selectedPersona = personas.find(p => p._hid === selectedPersonaId);
        if (!selectedPersona) return;

        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Menu Item", menus);
        const newMenu: IMenu = {
            _hid: `Menu.new-${timestamp}`,
            type: "menu",
            bundle: "",
            name: `newMenuItem${n}`,
            label: `New Menu Item ${n}`,
            icon: "article",
            parent: selectedPersona.primaryMenu.toString(),
            weight: 999,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: newMenu });
        dispatch({ type: "SELECT_MENU", id: getHid(newMenu._hid) });
    };

    const addNewAction = () => {
        if (!selectedMenuId) return;

        // If the selected menu is itself an action, add sibling (same parent)
        const selected = menus.find(m => m._hid === selectedMenuId);
        const actionParent = selected?.hiddenInLeftSidebar ? selected.parent : selectedMenuId;
        if (!actionParent) return;

        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Action", menus);
        const newAction: IMenu = {
            _hid: `Menu.new-${timestamp}`,
            type: "menu",
            bundle: "",
            name: `newAction${n}`,
            label: `New Action ${n}`,
            icon: "bolt",
            parent: actionParent,
            weight: 999,
            hiddenInLeftSidebar: true,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: newAction });
        dispatch({ type: "SELECT_MENU", id: getHid(newAction._hid) });
    };

    const addNewPersona = () => {
        const timestamp = Date.now().toString(36);
        const n = nextNumber("New Persona", personas);
        const primaryMenuId = `Menu.new-${timestamp}`;
        const newPersona: IPersona = {
            _hid: `Persona.new-${timestamp}`,
            type: "persona",
            bundle: "",
            name: `personaNewPersona${n}`,
            label: `New Persona ${n}`,
            icon: "person",
            color: "#1976d2",
            primaryMenu: primaryMenuId,
            weight: personas.length,
        } as IPersona;

        const rootMenu: IMenu = {
            _hid: primaryMenuId,
            type: "menu",
            bundle: newPersona.bundle,
            name: `${newPersona.name}`,
            label: newPersona.label,
            weight: 0,
            action: { _hid: "" } as IMenuAction,
        };

        dispatch({ type: "MENU_ADD", menu: rootMenu });
        dispatch({ type: "PERSONA_ADD", persona: newPersona });
        dispatch({ type: "SELECT_PERSONA", id: getHid(newPersona._hid) });
    };

    return (
        <div className={styles.bar}>
            <DeleteDropZone label="Delete" grow={false} />

            <div className={styles.adds}>
                <Chip
                    icon={<Icon name="person" size="sm" />}
                    label={<T>Add Persona</T>}
                    onClick={addNewPersona}
                    variant="outlined"
                />
                <Chip
                    icon={<Icon name="menu" size="sm" />}
                    label={<T>Add Menu Item</T>}
                    onClick={addNewMenu}
                    disabled={!selectedPersonaId}
                    variant="outlined"
                />
                <Chip
                    icon={<Icon name="bolt" size="sm" />}
                    label={<T>Add Action</T>}
                    onClick={addNewAction}
                    disabled={!selectedMenuId}
                    variant="outlined"
                />
            </div>
        </div>
    );
}
