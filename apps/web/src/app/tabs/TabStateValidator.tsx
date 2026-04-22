import { useEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { tabAtom } from "./TabContext";
import { validateTabState } from "./tabLocalStorage";

/**
 * Validates restored tab state against the current menu list.
 * Runs once when menus are loaded. Prunes tabs whose menuHid no longer exists.
 * Renders null — side-effect only component.
 */
export default function TabStateValidator() {
    const menus = useAtomValue(menusAtom);
    const tabState = useAtomValue(tabAtom);
    const dispatch = useSetAtom(tabAtom);
    const hasValidated = useRef(false);

    useEffect(() => {
        if (hasValidated.current || menus.length === 0 || tabState.tabs.length === 0) return;
        hasValidated.current = true;

        const menuHids = new Set(menus.map(m => m._hid));
        const validated = validateTabState(tabState, menuHids);

        if (!validated) {
            // All tabs were invalid — clear them
            dispatch({ type: "TAB_RESTORE", state: { tabs: [], panels: tabState.panels, activePanelId: tabState.activePanelId, maximizedPanelId: null } });
            return;
        }

        // Only dispatch if tabs were actually pruned
        if (validated.tabs.length < tabState.tabs.length) {
            dispatch({ type: "TAB_RESTORE", state: validated });
        }
    }, [menus, tabState, dispatch]);

    return null;
}
