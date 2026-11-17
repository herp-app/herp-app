import type { IMenu, IValues } from "herp-types";
import { parseContentHid } from "herp-types";
import { useContext } from "react";
import { useAtomValue, useSetAtom } from "jotai";
import { tabAtom, useActiveTab, useTabById, useTabId, runWillNavigateHooks } from "./TabContext";
import { getTabMenuHid } from "./ITab";
import { isChildOfMenu } from "./menuHierarchy";
import { useDataContextSet, useDataContextClear } from "../dataContext/DataContext";
import { personaAtom } from "../AppContext";
import { menusAtom } from "../../components/menus/MenuContext";
import { queryClient } from "../../Initializer";
import { getHid } from "../../utils/helper";
import { fetchContentEntity, resolveDefaultDisplayHid } from "../../utils/resolveDefaultDisplayHid";
import type { ContentNavigationOptions } from "../navigation/ContentNavigationContext";
import { ContentNavigationContext } from "../navigation/ContentNavigationContext";

/**
 * @file Tab navigation hooks of the desktop: opening menus and records in the current tab, a new
 * tab or a split pane (`go`, `goToContent`), with the before-navigate hooks of open tabs.
 * `goToContent` defers to a ContentNavigationContext override when one is mounted. Whether `go`
 * pushes or replaces the nav stack is judged by the parent's hid (see menuHierarchy), so a
 * populated parent of a view's row action pushes as the bare hid of the menu list does, and a
 * menu showing the same list as the parent counts as the parent.
 */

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
    // Tab this hook is rendered in (via TabIdContext). Links INSIDE a pane
    // must navigate their own pane — first focus it, then navigate —
    // regardless of which panel is globally active. Surfaces outside any tab
    // (sidebar menu tree, app bar, command palette) have no TabIdContext and
    // fall back to the active tab, as before.
    const sourceTabId = useTabId();
    const sourceTab = useTabById(sourceTabId);
    const activePersona = useAtomValue(personaAtom);
    const allMenus = useAtomValue(menusAtom);
    const [, setDelete] = useDataContextSet("delete");
    // Pre-fill values for a create-form opened via a `link` action (already
    // resolved against the source context by the caller). Read by FormSection.
    const [, setPrefill] = useDataContextSet<IValues>("prefill");
    const clearPrefill = useDataContextClear("prefill");
    // Set by surfaces without tabs (the mobile entry): record links go there instead.
    const contentNavigationOverride = useContext(ContentNavigationContext);

    /** Clone menu action so it can be safely mutated */
    const cloneAction = (menu: IMenu) => structuredClone(menu.action);

    /** Tab the navigation applies to: the source tab when inside a pane, else the active tab */
    const getRawTab = () => sourceTab ?? activeTab ?? null;

    /**
     * Focus the source tab's panel BEFORE navigating, so the reducer's
     * active-panel based actions (TAB_NAVIGATE, TAB_NAV_BACK, TAB_OPEN,
     * TAB_OPEN_IN_SPLIT) target the pane the interaction happened in.
     * No-op outside a tab context.
     */
    const focusSourcePanel = () => {
        if (sourceTab) {
            dispatch({ type: "PANEL_FOCUS", panelId: sourceTab.panelId });
        }
    };

    /** Run willNavigate hooks for the navigation's tab only */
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
        focusSourcePanel();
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
                const shouldPush = currentMenuHid ? isChildOfMenu(menu, currentMenuHid, allMenus) : false;

                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                    personaHid: opts?.personaHid ?? (getHid(activePersona?._hid) || undefined),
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
                const shouldPush = currentMenuHid ? isChildOfMenu(menu, currentMenuHid, allMenus) : false;

                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                    personaHid: opts?.personaHid ?? (getHid(activePersona?._hid) || undefined),
                });
            });
            return;
        }

        if (action.edit || action.display) {
            // No contentId side-write into the caller's DataContext here: the
            // navStack entry carries it and TabContentBridge publishes it into
            // the TARGET tab's own scope. Writing it at the caller (another
            // pane, or the root when invoked outside any tab) leaks the record
            // into unrelated tabs via the context chain fallback.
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
                const shouldPush = currentMenuHid ? isChildOfMenu(menu, currentMenuHid, allMenus) : false;

                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: menu._hid,
                    contentId: getHid(item?._hid) || undefined,
                    push: shouldPush,
                    currentResolvedLabel: shouldPush ? rawTab?.label : undefined,
                    // Caller-provided override wins over the live atom read —
                    // PersonaSwitcher needs this because persistPersona's atom
                    // update isn't visible yet inside the same event handler.
                    personaHid: opts?.personaHid ?? (getHid(activePersona?._hid) || undefined),
                });
            });
            return;
        }

        if (item && action.delete) {
            setDelete(item);
        }
    };

    /**
     * Menu-less deep-link: open a single content document by its hid in the
     * entity's canonical view. Resolution order:
     *   1. the entity's `defaultMenu` → standard `go(menu, { _hid })`
     *   2. the entity's `defaultDisplay` (or, if unset, the first Display
     *      registered for the entity) → rendered in a synthetic display tab
     * Used by deep-links that don't (and shouldn't) carry a menu, e.g. opening
     * a notification's source content. Resolves config at click time (cached).
     *
     * `opts.target` overrides the default new-tab placement (sameTab / newPane
     * — e.g. the workflow Navigate node); `opts.focus` false opens in the
     * background.
     */
    const goToContent = async (contentId: string, opts?: ContentNavigationOptions) => {
        if (contentNavigationOverride) {
            await contentNavigationOverride(contentId, opts);
            return;
        }
        // String() makes an id that is no string give no ref instead of an error.
        const ref = parseContentHid(String(contentId));
        if (!ref) return;
        const { bundle, entity: entityName } = ref;

        // A failed entity load falls through to the display-less no-op.
        const entity = await fetchContentEntity(contentId, queryClient);

        // Deep-links always open in a NEW tab so they never replace (and
        // menu-less-ify) whatever the user currently has active.
        const personaHid = getHid(activePersona?._hid) || undefined;

        // 1. Explicit default menu — full navigation context.
        const defaultMenuHid = entity?.defaultMenu ? getHid(entity.defaultMenu) : "";
        if (defaultMenuHid) {
            const menu = allMenus.find((m) => String(m._hid) === defaultMenuHid);
            if (menu) {
                goTarget(menu, { _hid: contentId }, {
                    target: opts?.target ?? "newTab",
                    focus: opts?.focus,
                    personaHid,
                });
                return;
            }
        }

        // 2. Default display (explicit, else the entity's first registered Display).
        const displayHid = await resolveDefaultDisplayHid(entity, queryClient);
        if (!displayHid) return;

        const action = { _hid: "", display: { _hid: displayHid, type: "display", bundle, name: entityName } } as IMenu["action"];
        const target = opts?.target ?? "newTab";
        if (target === "sameTab") {
            focusSourcePanel();
            runHooks(() => {
                dispatch({
                    type: "TAB_NAVIGATE",
                    action,
                    menuHid: `__content__${contentId}`,
                    contentId,
                    personaHid,
                });
            });
            return;
        }
        focusSourcePanel();
        dispatch({
            type: target === "newPane" ? "TAB_OPEN_IN_SPLIT" : "TAB_OPEN",
            action,
            menuHid: `__content__${contentId}`,
            contentId,
            personaHid,
            focus: opts?.focus,
        });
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
        focusSourcePanel();
        runHooks(() => {
            dispatch({
                type: "TAB_NAVIGATE",
                action: { _hid: "", custom: customId },
                menuHid: `__custom__${customId}`,
            });
        });
    };

    /**
     * After a create form saves, promote the tab from "create" to the edit of
     * the just-saved record: swaps the top navStack entry to the entity's edit
     * menu and pins the new hid, so the URL gains the hid, the tab label
     * resolves from the record and a browser-Back returns to the create form.
     *
     * `formHid` identifies the form the create menu opened; the matching edit
     * menu is the one whose `edit` arm targets the same form (add/edit menus
     * share a form and parent, differing only in link vs edit). Falls back to
     * swapping the current menu's own `link` arm to `edit` when no dedicated
     * edit menu exists.
     */
    const promoteToEdit = (formHid: string, contentId: string) => {
        const rawTab = getRawTab();
        if (!rawTab) return;
        const currentMenuHid = getTabMenuHid(rawTab);
        const currentMenu = allMenus.find((m) => String(m._hid) === currentMenuHid);

        const editCandidates = allMenus.filter(
            (m) => m.action?.edit && getHid(m.action.edit) === String(formHid),
        );
        // Prefer the edit menu sharing the create menu's parent (the add/edit
        // pair); otherwise the first edit menu for this form.
        const editMenu = editCandidates.find(
            (m) => currentMenu && m.parent === currentMenu.parent,
        ) ?? editCandidates[0];

        focusSourcePanel();

        if (editMenu) {
            dispatch({
                type: "TAB_PROMOTE_TO_EDIT",
                menuHid: String(editMenu._hid),
                action: cloneAction(editMenu),
                contentId,
            });
            return;
        }

        // Fallback: no dedicated edit menu — reuse the current menu but swap
        // its link arm to an edit arm so FormSection renders in edit mode.
        if (currentMenu?.action.link) {
            dispatch({
                type: "TAB_PROMOTE_TO_EDIT",
                menuHid: currentMenuHid,
                action: { _hid: currentMenu.action._hid ?? "", edit: currentMenu.action.link },
                contentId,
            });
        }
    };

    /**
     * Navigate back in the navStack to a specific index.
     */
    const back = (toIndex: number) => {
        focusSourcePanel();
        dispatch({ type: "TAB_NAV_BACK", toIndex });
    };

    /**
     * Restore the tab's most recent backHistory snapshot ("Save & Back" et al.)
     * — the same in-tab back the browser-Back trap performs. Uses the per-tab
     * chronological history rather than a navStack pop: sibling navigations
     * REPLACE the navStack (nothing to pop), so only backHistory reflects
     * "where I came from". Browser-history back (`navigate(-1)`) must NOT be
     * used — the URL is global across panes and would navigate the wrong one.
     * No-op when the tab has no previous entry (opened as the tab's root).
     */
    const backOne = () => {
        const rawTab = getRawTab();
        if (!rawTab || (rawTab.backHistory?.length ?? 0) === 0) return;
        focusSourcePanel();
        dispatch({ type: "TAB_HISTORY_BACK" });
    };

    /**
     * Open a menu in a new tab in the active panel.
     */
    const openInNewTab = (menu: IMenu, opts?: { personaHid?: string; item?: { _hid: string }; focus?: boolean }) => {
        focusSourcePanel();
        dispatch({
            type: "TAB_OPEN",
            action: cloneAction(menu),
            menuHid: menu._hid,
            contentId: getHid(opts?.item?._hid) || undefined,
            personaHid: opts?.personaHid ?? (getHid(activePersona?._hid) || undefined),
            focus: opts?.focus,
        });
    };

    /**
     * Open a menu in a new split panel.
     */
    const openInSplit = (menu: IMenu, opts?: { personaHid?: string; item?: { _hid: string }; focus?: boolean }) => {
        focusSourcePanel();
        dispatch({
            type: "TAB_OPEN_IN_SPLIT",
            action: cloneAction(menu),
            menuHid: menu._hid,
            contentId: getHid(opts?.item?._hid) || undefined,
            personaHid: opts?.personaHid ?? (getHid(activePersona?._hid) || undefined),
            focus: opts?.focus,
        });
    };

    /**
     * Open a menu at one of the three target surfaces — the shared dispatch
     * of every programmatic navigation (e.g. the workflow Navigate node).
     */
    const goTarget = (
        menu: IMenu,
        item: { _hid: string } | undefined,
        opts: { target: "sameTab" | "newTab" | "newPane"; focus?: boolean; personaHid?: string },
    ) => {
        if (opts.target === "newTab") {
            openInNewTab(menu, { personaHid: opts.personaHid, item, focus: opts.focus });
        } else if (opts.target === "newPane") {
            openInSplit(menu, { personaHid: opts.personaHid, item, focus: opts.focus });
        } else {
            go(menu, item, { personaHid: opts.personaHid });
        }
    };

    return { go, goTarget, goToContent, goCustom, back, backOne, promoteToEdit, openInNewTab, openInSplit };
}
