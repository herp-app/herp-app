import type { IMenu } from "herp-types";
import { useEffect, useRef } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { menusAtom } from "../../components/menus/MenuContext";
import { personaAtom } from "../AppContext";
import { tabAtom } from "./TabContext";
import useTabNavigate from "./useTabNavigate";
import { validateTabState } from "./tabLocalStorage";

/** Whether a menu actually navigates somewhere (vs. a pure grouping node). */
function isNavigable(menu: IMenu): boolean {
    const a = menu.action;
    return !!a && (!!a.link || !!a.edit || !!a.display || !!a.custom || !!a.delete);
}

/** First navigable, non-hidden menu in the persona's primary-menu subtree,
 *  depth-first by weight. Used as the home tab when none is open. */
function firstNavigableMenu(menus: IMenu[], rootHid: string): IMenu | undefined {
    const children = menus
        .filter(m => String(m.parent ?? "") === rootHid && !m.hiddenInLeftSidebar)
        .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));
    for (const child of children) {
        if (isNavigable(child)) return child;
        const deep = firstNavigableMenu(menus, String(child._hid));
        if (deep) return deep;
    }
    return undefined;
}

/**
 * Validates restored tab state against the current menu list (pruning tabs
 * whose menuHid no longer exists) and guarantees a home tab is always open —
 * if no tab remains, the persona's first primary menu is opened. Renders null.
 */
export default function TabStateValidator() {
    const menus = useAtomValue(menusAtom);
    const tabState = useAtomValue(tabAtom);
    const persona = useAtomValue(personaAtom);
    const dispatch = useSetAtom(tabAtom);
    const { go } = useTabNavigate();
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

    // Always keep a tab open: when none remain (fresh start, closed last tab,
    // or pruned-away tabs), open the persona's first primary menu.
    useEffect(() => {
        if (menus.length === 0 || tabState.tabs.length > 0) return;
        const primaryMenuHid = persona?.primaryMenu ? String(persona.primaryMenu) : "";
        if (!primaryMenuHid) return;
        const home = firstNavigableMenu(menus, primaryMenuHid);
        if (home) go(home);
    }, [menus, persona, tabState.tabs.length, go]);

    return null;
}
