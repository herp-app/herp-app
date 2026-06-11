import type { IMenu, IValues } from "herp-types";
import { useAtomValue, useSetAtom } from "jotai";
import { tabAtom, useActiveTab, runWillNavigateHooks } from "./TabContext";
import { getTabMenuHid } from "./ITab";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import { personaAtom } from "../AppContext";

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
    const dispatch = useSetAtom(tabAtom);
    const activeTab = useActiveTab();
    const activePersona = useAtomValue(personaAtom);
    const [, setDelete] = useDataContextSet("delete");
    const [, setContentId] = useDataContextSet<{ contentId: string }>("contentId");
    const clearContentId = useDataContextClear("contentId");
    // Pre-fill values for a create-form opened via a `link` action (already
    // resolved against the source context by the caller). Read by FormSection.
    const [, setPrefill] = useDataContextSet<IValues>("prefill");
    const clearPrefill = useDataContextClear("prefill");

    /** Clone menu action so it can be safely mutated */
    const cloneAction = (menu: IMenu) => structuredClone(menu.action);

    /** Get the active tab */
    const getRawTab = () => activeTab ?? null;

    /** Run willNavigate hooks for the active tab only */
    const runHooks = (callback: () => void) => {
        const rawTab = getRawTab();
        if (!rawTab) { callback(); return; }
        runWillNavigateHooks(rawTab.id, callback);
    };

    /**
     * Navigate the active tab to the given menu.
     * Determines push/replace/pop based on menu hierarchy.
     */
    const go = (menu: IMenu, item?: { _hid: string }, opts?: { personaHid?: string; prefill?: IValues }) => {
        const action = cloneAction(menu);

        if (action.custom) {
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
                    personaHid: opts?.personaHid ?? activePersona?._hid?.toString(),
                });
            });
            return;
        }

        if (action.link) {
            // Pre-fill the create-form (resolved by the caller). Clear otherwise
            // so a previous action's prefill doesn't leak into this one.
            if (opts?.prefill && Object.keys(opts.prefill).filter((k) => k !== "_hid").length > 0) {
                setPrefill(opts.prefill);
            } else {
                clearPrefill();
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
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                    personaHid: opts?.personaHid ?? activePersona?._hid?.toString(),
                });
            });
            return;
        }

        if (action.edit || action.display) {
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
                    // Caller-provided override wins over the live atom read —
                    // PersonaSwitcher needs this because persistPersona's atom
                    // update isn't visible yet inside the same event handler.
                    personaHid: opts?.personaHid ?? activePersona?._hid?.toString(),
                });
            });
            return;
        }

        if (item && action.delete) {
            setDelete(item);
        }
    };

    /**
     * Navigate the active tab to a custom page identified by `customId`.
     * Custom pages are hardcoded components (AdminSection, ProfileSection, LogsPage, ...)
     * rendered by ComponentSelector based on action.custom.
     *
     * No matching menu is required -- a synthetic menuHid is used to identify the entry
     * in the tab's navStack.
     */
    const goCustom = (customId: string) => {
        runHooks(() => {
            dispatch({
                type: "TAB_NAVIGATE",
                action: { _hid: "", custom: customId },
                menuHid: `__custom__${customId}`,
            });
        });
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
    const openInNewTab = (menu: IMenu, opts?: { personaHid?: string }) => {
        dispatch({
            type: "TAB_OPEN",
            action: cloneAction(menu),
            menuHid: menu._hid,
            personaHid: opts?.personaHid ?? activePersona?._hid?.toString(),
        });
    };

    /**
     * Open a menu in a new split panel.
     */
    const openInSplit = (menu: IMenu, opts?: { personaHid?: string }) => {
        dispatch({
            type: "TAB_OPEN_IN_SPLIT",
            action: cloneAction(menu),
            menuHid: menu._hid,
            personaHid: opts?.personaHid ?? activePersona?._hid?.toString(),
        });
    };

    return { go, goCustom, back, openInNewTab, openInSplit };
}
