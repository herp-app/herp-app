import type { IMenu } from "herp-types";
import { useTabDispatch } from "./TabContext";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import { useMenuState } from "../../components/menus/MenuContext";
import { getUntrackedObject } from "react-tracked";

/**
 * Tab-aware navigation hook. Replaces useMenuNavigate for tab-integrated navigation.
 *
 * - link actions: navigate the active tab (TAB_NAVIGATE)
 * - edit actions: set contentId on DataContext + navigate the active tab
 * - delete actions: set delete on DataContext (no tab change)
 */
export default function useTabNavigate() {
    const dispatch = useTabDispatch();
    const { willNavigateHooks } = useMenuState();
    const [, setDelete] = useDataContextSet("delete");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentId = useDataContextClear("contentId");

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
     * For link menus: updates the active tab's content.
     * For edit menus: sets contentId and navigates.
     * For delete menus: triggers delete action (no tab change).
     */
    /** Unwrap react-tracked proxy + break immer freeze */
    const cloneAction = (menu: IMenu) => structuredClone(getUntrackedObject(menu.action) ?? menu.action);

    const go = (menu: IMenu, item?: { _hid: string }) => {
        const action = cloneAction(menu);

        if (action.link) {
            runHooks(() => {
                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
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
                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    contentId: item?._hid.toString(),
                });
            });
            return;
        }

        if (item && action.delete) {
            setDelete(item);
        }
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

    return { go, openInNewTab, openInSplit };
}
