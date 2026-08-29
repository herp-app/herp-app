import type { IPersona } from "herp-types";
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
    // Set to true while we're applying an external URL change (browser back/forward,
    // direct entry) into the tab state. The next tab-change effect run must then
    // skip the URL push, otherwise the back-navigation would push the just-popped
    // entry right back onto the history stack.
    const syncingFromUrlRef = useRef(false);

    // URL changed externally (browser back/forward, direct URL entry)
    useEffect(() => {
        if (menus.length === 0 || lastNavigationRef.current === location.pathname) return;
        lastNavigationRef.current = location.pathname;

        // Skip the LIVE arrival of our own tab→URL sync pushes (flagged via
        // history state). Tab state is already authoritative for those — and
        // this effect can even re-run on a tabState change while such a push
        // is still in flight, observing a STALE location: processing that
        // re-activates (or, worse, rewrites) whichever tab happens to match
        // the old path, stealing focus from the pane the user just used.
        // Only the PUSH transition is skipped: a browser-back POP onto the
        // same flagged entry is a genuine user navigation and must activate.
        if (navigationType === "PUSH" && (location.state as { herpTabSync?: boolean } | null)?.herpTabSync) {
            return;
        }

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
                const isFirstUrlApply = !didApplyFirstUrlRef.current;
                didApplyFirstUrlRef.current = true;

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
                    // Mark this tab change as URL-driven so the tab→URL effect skips its push.
                    syncingFromUrlRef.current = true;
                    tabDispatch({ type: "TAB_ACTIVATE", tabId: matchingTab.id });
                    lastTabSyncRef.current = buildSyncKey(navStack);
                } else if (isFirstUrlApply || navigationType !== "POP") {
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
                // else: mid-session POP (browser back/forward) onto a URL no
                // open tab matches any more — a stale history entry from
                // pane/tab switching. The URL is one global stack over
                // multiple panes; replacing the active tab's navStack here
                // would clobber whatever that pane shows (e.g. a half-filled
                // form). Ignore it — the next real tab change re-syncs the URL.
            }
        }
    }, [menus, location, navigationType, persona, setPersona, personas, tabState.tabs, tabDispatch]);

    // Active tab changed => update URL
    useEffect(() => {
        if (menus.length === 0) return;

        // Skip the push when this tab change came from applying an external URL —
        // otherwise browser back/forward would immediately re-push the just-popped path.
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

        // Build URL from navStack
        let itemPath = "";
        for (const entry of rawTab.navStack) {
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

        // Skip if URL already matches (initial mount with restored tab matching the URL).
        if (itemPath && itemPath !== location.pathname && lastNavigationRef.current !== itemPath) {
            lastNavigationRef.current = itemPath;
            // Push so the browser back-button walks the user's actual nav
            // history. Flagged so the url→tab effect ignores the live arrival
            // of our own sync push (see above).
            navigate(itemPath, { state: { herpTabSync: true } });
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
