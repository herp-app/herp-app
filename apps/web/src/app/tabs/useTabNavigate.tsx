import type { IMenu } from "herp-types";
import { useTabDispatch, useActiveTab } from "./TabContext";
import { getTabMenuHid } from "./ITab";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import { useMenuState } from "../../components/menus/MenuContext";
import { getUntrackedObject } from "react-tracked";

/**
 * Check if targetMenu is a direct child of the menu identified by currentMenuHid.
 */
function isDirectChildMenu(targetMenu: IMenu, currentMenuHid: string): boolean {
    return targetMenu.parent === currentMenuHid;
}

/**
 * Tab-aware navigation hook. Replaces useMenuNavigate for tab-integrated navigation.
 *
 * - If the target menu is a child of the current menu → push onto navStack
 * - If the target menu exists in the current navStack → pop back to it
 * - Otherwise → replace the entire stack
 */
export default function useTabNavigate() {
    const dispatch = useTabDispatch();
    const activeTab = useActiveTab();
    const { menus, willNavigateHooks } = useMenuState();
    const [, setDelete] = useDataContextSet("delete");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentId = useDataContextClear("contentId");

    /** Unwrap react-tracked proxy + break immer freeze */
    const cloneAction = (menu: IMenu) => structuredClone(getUntrackedObject(menu.action) ?? menu.action);

    /** Get the raw (unproxied) active tab to safely access frozen navStack */
    const getRawTab = () => activeTab ? (getUntrackedObject(activeTab) ?? activeTab) : null;

    const runHooks = (callback: () => void) => {
        let currentHookIndex = -1;

        const next = () => {
            currentHookIndex++;
            if (currentHookIndex < willNavigateHooks.length && willNavigateHooks[currentHookIndex]) {
                willNavigateHooks[currentHookIndex](next);
            }
            if (willNavigateHooks.length === currentHookIndex) {
                callback();
            }
        };

        next();
    };

    /**
     * Navigate the active tab to the given menu.
     * Determines push/replace/pop based on menu hierarchy.
     */
    const go = (menu: IMenu, item?: { _hid: string }) => {
        const action = cloneAction(menu);

        if (action.link) {
            runHooks(() => {
                const rawTab = getRawTab();
                // Check if this menu exists in the navStack (pop back)
                if (rawTab) {
                    const stackIndex = rawTab.navStack.findIndex(e => e.menuHid === menu._hid);
                    if (stackIndex !== -1 && stackIndex < rawTab.navStack.length - 1) {
                        dispatch({ type: "TAB_NAV_BACK", toIndex: stackIndex });
                        return;
                    }
                }

                // Check if target is a descendant of current menu (push)
                const currentMenuHid = rawTab ? getTabMenuHid(rawTab) : null;
                const shouldPush = currentMenuHid ? isDirectChildMenu(menu, currentMenuHid) : false;

                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                });
            });
            return;
        }

        if (action.edit) {
            if (item) {
                setContentId({ contentId: item._hid.toString() });
            } else {
                clearContentId();
            }
            runHooks(() => {
                const rawTab = getRawTab();
                // Check if this menu exists in the navStack (pop back)
                if (rawTab) {
                    const stackIndex = rawTab.navStack.findIndex(e => e.menuHid === menu._hid);
                    if (stackIndex !== -1 && stackIndex < rawTab.navStack.length - 1) {
                        dispatch({ type: "TAB_NAV_BACK", toIndex: stackIndex });
                        return;
                    }
                }

                // Check if target is a descendant of current menu (push)
                const currentMenuHid = rawTab ? getTabMenuHid(rawTab) : null;
                const shouldPush = currentMenuHid ? isDirectChildMenu(menu, currentMenuHid) : false;

                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    contentId: item?._hid.toString(),
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                });
            });
            return;
        }

        if (item && action.delete) {
            setDelete(item);
        }
    };

    /**
     * Navigate back in the navStack to a specific index.
     */
    const back = (toIndex: number) => {
        dispatch({ type: "TAB_NAV_BACK", toIndex });
    };

    /**
     * Open a menu in a new tab in the active panel.
     */
    const openInNewTab = (menu: IMenu) => {
        dispatch({
            type: "TAB_OPEN",
            action: cloneAction(menu),
            menuHid: menu._hid,
        });
    };

    /**
     * Open a menu in a new split panel.
     */
    const openInSplit = (menu: IMenu) => {
        dispatch({
            type: "TAB_OPEN_IN_SPLIT",
            action: cloneAction(menu),
            menuHid: menu._hid,
        });
    };

    return { go, back, openInNewTab, openInSplit };
}
