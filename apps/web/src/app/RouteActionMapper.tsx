import type { IMenu, IPersona } from "herp-types";
import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { useAtomValue, useSetAtom } from "jotai";
import { menusAtom } from "../components/menus/MenuContext";
import { getMenusFromPath, getPathFromMenu } from "../components/menus/MenuUtils";
import { getHid } from "../utils/helper";
import useConfiguration from "../utils/useConfiguration";
import { personaAtom, setPersonaAtom } from "./AppContext";
import { tabAtom } from "./tabs/TabContext";
import { getTabMenuHid, getTabContentId } from "./tabs/ITab";
import type { ITab, ITabNavEntry } from "./tabs/ITab";

export default function RouteActionMapper() {
    const menus = useAtomValue(menusAtom);
    const tabState = useAtomValue(tabAtom);
    const tabDispatch = useSetAtom(tabAtom);
    const location = useLocation();
    const navigate = useNavigate();
    const navigationType = useNavigationType();
    const persona = useAtomValue(personaAtom);
    const setPersona = useSetAtom(setPersonaAtom);
    const { data: personas } = useConfiguration<Array<IPersona>>("/personas");

    const lastNavigationRef = useRef<string>("");
    const lastTabSyncRef = useRef<string>("");
    // First URL application after mount = direct entry / reload — the one case
    // where the URL may legitimately (re)write a tab's navStack.
    const didApplyFirstUrlRef = useRef(false);
    // Guards the one-shot default landing (below) so it fires at most once per mount.
    const didInitialLandRef = useRef(false);
    // Set to true while we're applying an external URL change into the tab
    // state. The next tab-change effect run must then skip its URL sync.
    const syncingFromUrlRef = useRef(false);
    // One-shot: the same-path buffer entry pushed after startup so the FIRST
    // browser-Back lands on it (POP) instead of leaving the app — see the
    // back-trap effect below.
    const armedBackTrapRef = useRef(false);

    // URL → tab state. Browser history is NOT a navigation source here: only
    // the initial URL (direct entry / reload / shared link) and explicit
    // in-app pushes (e.g. UiModeSwitcher's navigate("/admin")) are applied.
    // POPs are handled exclusively by the back-trap below, and our own sync
    // navigations (flagged `herpTabSync`) are skipped — tab state is already
    // authoritative for those.
    useEffect(() => {
        if (menus.length === 0) return;
        const isFirstUrlApply = !didApplyFirstUrlRef.current;
        if (!isFirstUrlApply) {
            if (navigationType === "POP") return;
            if ((location.state as { herpTabSync?: boolean } | null)?.herpTabSync) return;
        }
        if (lastNavigationRef.current === location.pathname) return;
        lastNavigationRef.current = location.pathname;
        didApplyFirstUrlRef.current = true;

        const path: Array<string> = location.pathname.replace(/^\//g, "").split("/");
        const menuOfPath = getMenusFromPath(menus, path);

        // Check if persona changed via first path element
        if (menuOfPath && menuOfPath.length > 0) {
            const personaMenu = menuOfPath[0];
            if ((!persona || getHid(persona?.primaryMenu) !== getHid(personaMenu)) && personas) {
                const personaToSet = personas.find(p => getHid(p.primaryMenu) === getHid(personaMenu));
                if (personaToSet) {
                    setPersona(personaToSet);
                }
            }
        }

        if (menuOfPath && menuOfPath.length > 0) {
            // Parse the URL into navStack entries by consuming menu segments + optional contentId pairs
            const navStack = parseUrlToNavStack(path, menus);

            if (navStack.length > 0) {
                const topEntry = navStack[navStack.length - 1];

                // Check if there's an existing tab matching this full navStack
                const rawTabs = tabState.tabs;
                const matchingTab = rawTabs.find((tab: ITab) => {
                    const tabMenuHid = getTabMenuHid(tab);
                    const tabContentId = getTabContentId(tab);
                    if (tabMenuHid !== topEntry.menuHid) return false;
                    if (topEntry.contentId && tabContentId !== topEntry.contentId) return false;
                    if (!topEntry.contentId && tabContentId) return false;
                    return true;
                });

                if (matchingTab) {
                    // Mark this tab change as URL-driven so the tab→URL effect skips its sync.
                    syncingFromUrlRef.current = true;
                    tabDispatch({ type: "TAB_ACTIVATE", tabId: matchingTab.id });
                    lastTabSyncRef.current = buildSyncKey(navStack);
                } else {
                    // Navigate using the last entry; if there are multiple entries, push them
                    syncingFromUrlRef.current = true;
                    const lastEntry = navStack[navStack.length - 1];
                    tabDispatch({
                        type: "TAB_NAVIGATE",
                        action: lastEntry.action,
                        menuHid: lastEntry.menuHid,
                        contentId: lastEntry.contentId,
                    });
                    lastTabSyncRef.current = buildSyncKey(navStack);
                }
            }
        }
    }, [menus, location, navigationType, persona, setPersona, personas, tabState.tabs, tabDispatch]);

    // Back-trap arming: once the workspace is ready, push ONE same-path buffer
    // entry. The browser-Back button then always lands on the entry below it
    // (a POP we intercept) instead of walking real history or leaving the app.
    useEffect(() => {
        if (armedBackTrapRef.current) return;
        if (menus.length === 0) return;
        const panel = tabState.panels.find(p => p.id === tabState.activePanelId);
        if (!panel?.activeTabId) return;
        armedBackTrapRef.current = true;
        // NATIVE pushState, not router navigate: react-router turns a
        // same-path navigation into a REPLACE, which would swallow the
        // buffer entry. The router never needs to know about it — the entry
        // is only ever popped FROM, and the replace-sync overwrites it with
        // proper router state on the next tab change.
        window.history.pushState({ herpBackTrapBuffer: true }, "", window.location.href);
    }, [menus, tabState, navigate, location.pathname]);

    // Back-trap: the browser-Back button restores the ACTIVE tab's most
    // recent backHistory snapshot — a real per-tab chronological history,
    // covering sibling navigations that REPLACE the breadcrumb navStack too.
    // Browser history itself is deliberately ignored as a navigation source:
    // one global URL over multiple panes made history walks rewrite whichever
    // pane happened to match. After the in-tab back we re-arm the buffer
    // entry; the tab→URL replace-sync then corrects its path. With an empty
    // history nothing is re-armed (the NEXT Back leaves the app) — but the
    // URL is re-synced to the active tab so the address bar never goes stale.
    // (Trade-off, by design: the Forward button is inert.)
    const tabStateRef = useRef(tabState);
    tabStateRef.current = tabState;
    const menusRef = useRef(menus);
    menusRef.current = menus;
    const tabDispatchRef = useRef(tabDispatch);
    tabDispatchRef.current = tabDispatch;
    const navigateRef = useRef(navigate);
    navigateRef.current = navigate;
    // Empty-deps: the listener is registered ONCE and never torn down. Earlier
    // it depended on [tabDispatch, navigate]; `navigate`'s identity changes on
    // every location change, so the listener was detached and reattached on
    // each navigation — a window where the browser-Back popstate could arrive
    // with no listener attached. Refs keep the latest values without re-binding.
    useEffect(() => {
        const onPopState = () => {
            // Let the router process the pop first, then correct course.
            queueMicrotask(() => {
                const tabDispatch = tabDispatchRef.current;
                const navigate = navigateRef.current;
                const state = tabStateRef.current;
                const panel = state.panels.find(p => p.id === state.activePanelId);
                const tab = panel?.activeTabId ? state.tabs.find(t => t.id === panel.activeTabId) : undefined;
                if (!tab) return;
                if ((tab.backHistory?.length ?? 0) > 0) {
                    // Re-arm the buffer natively (see the arming effect), then
                    // restore the previous tab state; the tab→URL replace-sync
                    // corrects the URL to the restored path.
                    window.history.pushState({ herpBackTrapBuffer: true }, "", window.location.href);
                    tabDispatch({ type: "TAB_HISTORY_BACK" });
                } else {
                    const itemPath = buildPathFromNavStack(tab.navStack, menusRef.current);
                    if (itemPath && itemPath !== window.location.pathname) {
                        navigate(itemPath, { replace: true, state: { herpTabSync: true } });
                    }
                }
            });
        };
        window.addEventListener("popstate", onPopState);
        return () => window.removeEventListener("popstate", onPopState);
    }, []);

    // Active tab changed => update URL
    useEffect(() => {
        if (menus.length === 0) return;

        // Skip the sync when this tab change came from applying an external URL.
        if (syncingFromUrlRef.current) {
            syncingFromUrlRef.current = false;
            return;
        }

        // Derive active tab from raw state inside the effect.
        const rawState = tabState;
        const panel = rawState.panels.find(p => p.id === rawState.activePanelId);
        const rawTab = panel?.activeTabId ? rawState.tabs.find(t => t.id === panel.activeTabId) : undefined;
        if (!rawTab) return;

        const syncKey = buildSyncKeyFromTab(rawTab);
        if (syncKey === lastTabSyncRef.current) return;
        lastTabSyncRef.current = syncKey;

        const itemPath = buildPathFromNavStack(rawTab.navStack, menus);

        // Skip if URL already matches (initial mount with restored tab matching the URL).
        if (itemPath && itemPath !== location.pathname && lastNavigationRef.current !== itemPath) {
            lastNavigationRef.current = itemPath;
            // REPLACE, never push: the address bar mirrors the active tab (so
            // links stay copyable) but browser history must not grow — the
            // Back button is owned by the back-trap above and always performs
            // an in-tab back. Flagged so the url→tab effect ignores it.
            navigate(itemPath, { replace: true, state: { herpTabSync: true } });
        }
    }, [tabState, menus, navigate, location.pathname]);

    // Default landing: on the root path with no restored tab (a fresh login without a persisted
    // tab state), open the persona's primary menu — the Home dashboard — so the user lands there
    // instead of on a blank screen. Runs at most once per mount; a returning user with a restored
    // tab is left to the tab→URL effect above.
    useEffect(() => {
        if (didInitialLandRef.current) return;
        if (menus.length === 0 || !personas || personas.length === 0) return;
        if (location.pathname !== "/") return;

        const panel = tabState.panels.find(p => p.id === tabState.activePanelId);
        const activeTab = panel?.activeTabId ? tabState.tabs.find(t => t.id === panel.activeTabId) : undefined;
        if (activeTab) { didInitialLandRef.current = true; return; }

        const primaryMenuHid = getHid(persona?.primaryMenu) || getHid(personas[0]?.primaryMenu);
        const homeMenu = primaryMenuHid ? menus.find(m => m._hid === primaryMenuHid) : undefined;
        if (!homeMenu) return;

        const path = "/" + getPathFromMenu(homeMenu, menus).join("/");
        if (path && path !== "/") {
            didInitialLandRef.current = true;
            navigate(path, { replace: true });
        }
    }, [menus, personas, persona, location.pathname, tabState, navigate]);

    return null;
}

/** Build the canonical URL path for a tab's navStack (first entry = full
 *  path from the menu root, subsequent entries append their menu name,
 *  contentIds appended as extra segments). */
function buildPathFromNavStack(navStack: ITabNavEntry[], menus: IMenu[]): string {
    let itemPath = "";
    for (const entry of navStack) {
        const menu = menus.find(m => m._hid === entry.menuHid);
        if (!menu) break;

        // For the first entry, use full path from root. For subsequent, just append menu name.
        if (itemPath === "") {
            itemPath = "/" + getPathFromMenu(menu, menus).join("/");
        } else {
            itemPath += "/" + menu.name;
        }

        if (entry.contentId) {
            itemPath += "/" + entry.contentId;
        }
    }
    return itemPath;
}

/**
 * Parse a URL path into navStack entries.
 * Walks the menu tree, consuming segments. When a segment doesn't match
 * a child menu, it's treated as a contentId for the current menu.
 */
function parseUrlToNavStack(path: string[], menus: { _hid: string; name: string; parent?: string; action: any }[]): ITabNavEntry[] {
    const navStack: ITabNavEntry[] = [];
    let i = 0;
    let parentHid: string | undefined = undefined;

    while (i < path.length) {
        const segment = path[i];

        // Find menu matching this segment
        const menu = menus.find(m =>
            m.name === segment && (parentHid ? m.parent === parentHid : !m.parent)
        );

        if (menu) {
            // Check if the next segment is a contentId (not a child menu name)
            let contentId: string | undefined;
            if (i + 1 < path.length) {
                const nextSegment = path[i + 1];
                const childMenu = menus.find(m => m.name === nextSegment && m.parent === menu._hid);
                if (!childMenu) {
                    // Next segment is a contentId
                    contentId = nextSegment;
                    i++; // consume the contentId segment
                }
            }

            navStack.push({
                menuHid: menu._hid,
                action: structuredClone(menu.action),
                contentId,
            });

            parentHid = menu._hid;
            i++;
        } else {
            // Segment doesn't match any menu — stop parsing
            break;
        }
    }

    return navStack;
}

function buildSyncKey(navStack: ITabNavEntry[]): string {
    return navStack.map(e => `${e.menuHid}:${e.contentId ?? ""}`).join("|");
}

function buildSyncKeyFromTab(tab: { navStack: ITabNavEntry[] }): string {
    return buildSyncKey(tab.navStack);
}
