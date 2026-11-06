import type { ITab, ITabState, ISplitPanel, TabAction } from "./ITab";
import { getTabAction, getTabContentId, getTabMenuHid } from "./ITab";
import React, { useContext, useEffect, useMemo, useRef } from "react";
import { atom, useAtomValue } from "jotai";
import { atomWithReducer } from "jotai/utils";
import produce from "immer";
import { saveTabState, loadTabState, getDefaultTabState } from "./tabLocalStorage";
import { randomUuid } from "herp-types/utils";

/**
 * @file State of the workspace tabs and split panels. Each tab has a navigation stack and a
 * back history. The reducer can navigate, go back, promote to edit, open, close and move tabs,
 * set the label, record or breadcrumb of a tab, and run panel actions. The state is saved in
 * localStorage. The file also has the atoms, the tab id context and the hooks that read the
 * state, like the will-navigate hooks of each tab.
 */

// --- Helpers ---

function getActivePanel(state: ITabState): ISplitPanel | undefined {
    return state.panels.find(p => p.id === state.activePanelId);
}

function getActiveTab(state: ITabState): ITab | undefined {
    const panel = getActivePanel(state);
    if (!panel?.activeTabId) return undefined;
    return state.tabs.find(t => t.id === panel.activeTabId);
}

function getTabsForPanel(state: ITabState, panelId: string): ITab[] {
    return state.tabs.filter(t => t.panelId === panelId);
}

function createTab(
    action: TabAction & { type: "TAB_OPEN" | "TAB_OPEN_IN_SPLIT" | "TAB_NAVIGATE" },
    panelId: string,
    inheritFrom?: ITab,
): ITab {
    return {
        id: randomUuid(),
        navStack: [{
            menuHid: action.menuHid,
            action: action.action,
            contentId: action.contentId,
        }],
        breadcrumbOverrides: {},
        panelId,
        // Inherit the source tab's left-sidebar menu expansion so a new
        // tab opens with the same menu tree the user just had in front
        // of them — and then diverges independently when they toggle.
        expandedMenus: inheritFrom?.expandedMenus ? { ...inheritFrom.expandedMenus } : undefined,
        // Snapshot the persona active when the tab was opened. Falls back
        // to inheriting the source tab's persona if the caller didn't
        // provide one (e.g. menu clicks within a tab).
        personaHid: action.personaHid ?? inheritFrom?.personaHid,
    };
}

// --- Reducer ---

const BACK_HISTORY_LIMIT = 25;

/** Snapshot the tab's current navStack into its backHistory (size-capped).
 *  Called BEFORE any mutation of the navStack so the browser-Back trap can
 *  restore the previous state — including sibling navigations that REPLACE
 *  the stack and are invisible to the breadcrumb drill-down chain. */
function snapshotBackHistory(tab: ITab): void {
    const snapshot = tab.navStack.map(e => ({ ...e }));
    tab.backHistory = [...(tab.backHistory ?? []), snapshot].slice(-BACK_HISTORY_LIMIT);
}

const reducer = (state: ITabState, action: TabAction): ITabState => {
    const newState = produce(state, (draft) => {
        switch (action.type) {
            case "TAB_NAVIGATE": {
                const panel = draft.panels.find(p => p.id === draft.activePanelId);
                if (!panel) break;

                if (panel.activeTabId) {
                    const tab = draft.tabs.find(t => t.id === panel.activeTabId);
                    if (tab) {
                        snapshotBackHistory(tab);
                        if (action.push) {
                            // Snapshot the current entry's label before pushing
                            if (action.currentResolvedLabel) {
                                const currentEntry = tab.navStack[tab.navStack.length - 1];
                                if (currentEntry) {
                                    currentEntry.resolvedLabel = action.currentResolvedLabel;
                                }
                            }
                            // Push onto navStack (sub-navigation)
                            tab.navStack.push({
                                menuHid: action.menuHid,
                                action: action.action,
                                contentId: action.contentId,
                            });
                        } else {
                            // Replace: reset stack to single entry
                            tab.navStack = [{
                                menuHid: action.menuHid,
                                action: action.action,
                                contentId: action.contentId,
                            }];
                        }
                        // Snapshot the persona active at navigation time.
                        // Only overwrite when the caller provided one — a
                        // bare menu click without persona context keeps the
                        // tab's previous persona binding intact.
                        if (action.personaHid !== undefined) {
                            tab.personaHid = action.personaHid;
                        }
                        tab.label = undefined;
                        tab.breadcrumbOverrides = {};
                    }
                } else {
                    const newTab = createTab(action, panel.id, getActiveTab(draft));
                    draft.tabs.push(newTab);
                    panel.activeTabId = newTab.id;
                }
                break;
            }

            case "TAB_NAV_BACK": {
                const activeTab = getActiveTab(draft);
                if (!activeTab || action.toIndex < 0) break;
                if (action.toIndex >= activeTab.navStack.length - 1) break;
                snapshotBackHistory(activeTab);
                // Pop stack back to toIndex (inclusive)
                activeTab.navStack.splice(action.toIndex + 1);
                activeTab.label = undefined;
                activeTab.breadcrumbOverrides = {};
                break;
            }

            case "TAB_HISTORY_BACK": {
                const activeTab = getActiveTab(draft);
                const history = activeTab?.backHistory;
                if (!activeTab || !history || history.length === 0) break;
                activeTab.navStack = history[history.length - 1];
                activeTab.backHistory = history.slice(0, -1);
                activeTab.label = undefined;
                activeTab.breadcrumbOverrides = {};
                break;
            }

            case "TAB_PROMOTE_TO_EDIT": {
                const activeTab = getActiveTab(draft);
                if (!activeTab) break;
                snapshotBackHistory(activeTab);
                // Replace only the TOP entry (the create form) — any parent
                // drill-down (e.g. a list the create was opened from) stays as
                // the breadcrumb root.
                const top = activeTab.navStack.length - 1;
                activeTab.navStack[top] = {
                    menuHid: action.menuHid,
                    action: action.action,
                    contentId: action.contentId,
                };
                activeTab.label = undefined;
                activeTab.breadcrumbOverrides = {};
                break;
            }

            case "TAB_OPEN": {
                const panel = draft.panels.find(p => p.id === draft.activePanelId);
                if (!panel) break;

                const newTab = createTab(action, panel.id, getActiveTab(draft));
                draft.tabs.push(newTab);
                // focus:false = background tab — it appears in the bar only.
                if (action.focus !== false) panel.activeTabId = newTab.id;
                break;
            }

            case "TAB_OPEN_IN_SPLIT": {
                const sourceTab = getActiveTab(draft);
                if (draft.panels.length >= 2) {
                    const otherPanel = draft.panels.find(p => p.id !== draft.activePanelId);
                    if (!otherPanel) break;
                    const newTab = createTab(action, otherPanel.id, sourceTab);
                    draft.tabs.push(newTab);
                    if (action.focus !== false) {
                        otherPanel.activeTabId = newTab.id;
                        draft.activePanelId = otherPanel.id;
                    }
                } else {
                    const newPanelId = randomUuid();
                    const newTab = createTab(action, newPanelId, sourceTab);
                    draft.tabs.push(newTab);

                    for (const panel of draft.panels) {
                        panel.size = 50;
                    }

                    // A fresh panel always shows its only tab; focus governs
                    // whether the user's active panel switches over to it.
                    draft.panels.push({
                        id: newPanelId,
                        activeTabId: newTab.id,
                        size: 50,
                    });
                    if (action.focus !== false) draft.activePanelId = newPanelId;
                }
                break;
            }

            case "TAB_CLOSE": {
                const tabIndex = draft.tabs.findIndex(t => t.id === action.tabId);
                if (tabIndex === -1) break;

                const tab = draft.tabs[tabIndex];
                const panelTabs = getTabsForPanel(draft, tab.panelId);
                const panel = draft.panels.find(p => p.id === tab.panelId);

                draft.tabs.splice(tabIndex, 1);

                if (panel && panel.activeTabId === action.tabId) {
                    const remainingTabs = panelTabs.filter(t => t.id !== action.tabId);
                    if (remainingTabs.length > 0) {
                        const closedIndex = panelTabs.findIndex(t => t.id === action.tabId);
                        const nextIndex = Math.min(closedIndex, remainingTabs.length - 1);
                        panel.activeTabId = remainingTabs[nextIndex].id;
                    } else {
                        panel.activeTabId = null;

                        if (draft.panels.length > 1) {
                            const panelIndex = draft.panels.findIndex(p => p.id === panel.id);
                            draft.panels.splice(panelIndex, 1);

                            if (draft.panels.length === 1) {
                                draft.panels[0].size = 100;
                            }

                            if (draft.activePanelId === panel.id) {
                                draft.activePanelId = draft.panels[0].id;
                            }

                            if (draft.maximizedPanelId === panel.id) {
                                draft.maximizedPanelId = null;
                            }
                        }
                    }
                }
                break;
            }

            case "TAB_ACTIVATE": {
                const tab = draft.tabs.find(t => t.id === action.tabId);
                if (!tab) break;

                const panel = draft.panels.find(p => p.id === tab.panelId);
                if (panel) {
                    panel.activeTabId = action.tabId;
                }
                draft.activePanelId = tab.panelId;
                break;
            }

            case "TAB_REORDER": {
                const tab = draft.tabs.find(t => t.id === action.tabId);
                if (!tab) break;

                const panelTabs = draft.tabs
                    .map((t, i) => ({ tab: t, globalIndex: i }))
                    .filter(entry => entry.tab.panelId === tab.panelId);

                const currentPanelIndex = panelTabs.findIndex(entry => entry.tab.id === action.tabId);
                if (currentPanelIndex === -1 || currentPanelIndex === action.newIndex) break;

                const [removed] = panelTabs.splice(currentPanelIndex, 1);
                panelTabs.splice(action.newIndex, 0, removed);

                const reorderedPanelTabs = panelTabs.map(entry => entry.tab);

                draft.tabs = [];
                let inserted = false;
                for (const t of state.tabs) {
                    if (t.panelId === tab.panelId) {
                        if (!inserted) {
                            draft.tabs.push(...reorderedPanelTabs);
                            inserted = true;
                        }
                    } else {
                        draft.tabs.push(t);
                    }
                }
                if (!inserted) {
                    draft.tabs.push(...reorderedPanelTabs);
                }
                break;
            }

            case "TAB_MOVE_TO_PANEL": {
                const tab = draft.tabs.find(t => t.id === action.tabId);
                if (!tab) break;

                const sourcePanel = draft.panels.find(p => p.id === tab.panelId);
                const targetPanel = draft.panels.find(p => p.id === action.targetPanelId);
                if (!targetPanel) break;

                const oldPanelId = tab.panelId;
                tab.panelId = action.targetPanelId;

                if (sourcePanel && sourcePanel.activeTabId === action.tabId) {
                    const remaining = draft.tabs.filter(t => t.panelId === oldPanelId && t.id !== action.tabId);
                    sourcePanel.activeTabId = remaining.length > 0 ? remaining[0].id : null;

                    if (remaining.length === 0 && draft.panels.length > 1) {
                        const idx = draft.panels.findIndex(p => p.id === oldPanelId);
                        draft.panels.splice(idx, 1);
                        if (draft.panels.length === 1) {
                            draft.panels[0].size = 100;
                        }
                        if (draft.maximizedPanelId === oldPanelId) {
                            draft.maximizedPanelId = null;
                        }
                    }
                }

                targetPanel.activeTabId = action.tabId;
                draft.activePanelId = action.targetPanelId;
                break;
            }

            case "TAB_SET_LABEL": {
                const tab = draft.tabs.find(t => t.id === action.tabId);
                if (tab) {
                    tab.label = action.label;
                }
                break;
            }

            case "TAB_SET_CONTENT_ID": {
                const tab = draft.tabs.find(t => t.id === action.tabId);
                const top = tab?.navStack[tab.navStack.length - 1];
                if (!top || top.menuHid !== action.menuHid) break;
                if (action.contentId) {
                    top.contentId = action.contentId;
                } else {
                    delete top.contentId;
                }
                break;
            }

            case "TAB_SET_BREADCRUMB": {
                const activeTab = getActiveTab(draft);
                if (activeTab) {
                    activeTab.breadcrumbOverrides[action.menuHid] = action.label;
                }
                break;
            }

            case "TAB_SET_MENU_EXPANSION": {
                const activeTab = getActiveTab(draft);
                if (activeTab) {
                    if (!activeTab.expandedMenus) activeTab.expandedMenus = {};
                    activeTab.expandedMenus[action.menuHid] = action.expanded;
                }
                break;
            }

            case "PANEL_CLOSE": {
                if (draft.panels.length <= 1) break;

                const panelIndex = draft.panels.findIndex(p => p.id === action.panelId);
                if (panelIndex === -1) break;

                const remainingPanel = draft.panels.find(p => p.id !== action.panelId);
                if (!remainingPanel) break;

                for (const tab of draft.tabs) {
                    if (tab.panelId === action.panelId) {
                        tab.panelId = remainingPanel.id;
                    }
                }

                draft.panels.splice(panelIndex, 1);
                remainingPanel.size = 100;

                if (draft.activePanelId === action.panelId) {
                    draft.activePanelId = remainingPanel.id;
                }
                if (draft.maximizedPanelId === action.panelId) {
                    draft.maximizedPanelId = null;
                }

                if (!remainingPanel.activeTabId) {
                    const panelTabs = draft.tabs.filter(t => t.panelId === remainingPanel.id);
                    if (panelTabs.length > 0) {
                        remainingPanel.activeTabId = panelTabs[0].id;
                    }
                }
                break;
            }

            case "PANEL_RESIZE": {
                for (const panel of draft.panels) {
                    if (action.sizes[panel.id] !== undefined) {
                        panel.size = action.sizes[panel.id];
                    }
                }
                break;
            }

            case "PANEL_TOGGLE_MAXIMIZE": {
                if (draft.panels.length < 2) break;

                if (draft.maximizedPanelId === action.panelId) {
                    draft.maximizedPanelId = null;
                    for (const panel of draft.panels) {
                        panel.size = 50;
                    }
                } else {
                    draft.maximizedPanelId = action.panelId;
                    for (const panel of draft.panels) {
                        panel.size = panel.id === action.panelId ? 90 : 10;
                    }
                }
                break;
            }

            case "PANEL_FOCUS": {
                if (draft.panels.some(p => p.id === action.panelId)) {
                    draft.activePanelId = action.panelId;
                }
                break;
            }

            case "TAB_RESTORE": {
                draft.tabs = action.state.tabs;
                draft.panels = action.state.panels;
                draft.activePanelId = action.state.activePanelId;
                draft.maximizedPanelId = action.state.maximizedPanelId;
                break;
            }
        }
    });

    return newState;
};

// --- Atoms ---

const initialState: ITabState = loadTabState() ?? getDefaultTabState();

const tabBaseAtom = atomWithReducer(initialState, reducer);
tabBaseAtom.debugLabel = 'Tab:base';

/** Panel sizes -- separate atom so resizing doesn't trigger content re-renders */
export const panelSizesAtom = atom<Record<string, number>>(
    Object.fromEntries(initialState.panels.map(p => [p.id, p.size]))
);
panelSizesAtom.debugLabel = 'Tab:panelSizes';

/** Resets the workspace to a single empty panel. The restored state was read from
 *  localStorage at module load, so clearing the storage alone would not undo it
 *  within a running session (see `SessionScope`). */
export const resetTabStateAtom = atom(null, (_get, set) => {
    const empty = getDefaultTabState();
    set(tabBaseAtom, { type: "TAB_RESTORE", state: empty });
    set(panelSizesAtom, Object.fromEntries(empty.panels.map(p => [p.id, p.size])));
});
resetTabStateAtom.debugLabel = 'Tab:reset';

/** Write-through atom that persists to localStorage after every dispatch.
 *  PANEL_RESIZE is handled separately via panelSizesAtom to avoid re-rendering tab content. */
export const tabAtom = atom(
    (get) => get(tabBaseAtom),
    (get, set, action: TabAction) => {
        if (action.type === "PANEL_RESIZE") {
            // Only update sizes atom -- no reducer dispatch, no content re-render
            set(panelSizesAtom, { ...get(panelSizesAtom), ...action.sizes });
            // Persist: merge sizes into current state for localStorage
            const state = get(tabBaseAtom);
            const withSizes = {
                ...state,
                panels: state.panels.map(p => ({
                    ...p,
                    size: action.sizes[p.id] ?? p.size,
                })),
            };
            saveTabState(withSizes);
            return;
        }

        set(tabBaseAtom, action);
        const newState = get(tabBaseAtom);

        // Sync panelSizesAtom when panels change structurally
        const newSizes: Record<string, number> = {};
        for (const p of newState.panels) {
            newSizes[p.id] = p.size;
        }
        set(panelSizesAtom, newSizes);

        saveTabState(newState);
    },
);
tabAtom.debugLabel = 'Tab';

/** Derived: active tab based on activePanelId */
export const activeTabAtom = atom((get) => {
    const state = get(tabAtom);
    return getActiveTab(state);
});
activeTabAtom.debugLabel = 'Tab:activeTab';

// --- Derived hooks (most take parameters, so they cannot be static atoms) ---

export function useActiveTab(): ITab | undefined {
    return useAtomValue(activeTabAtom);
}

/** Look up a tab by id — e.g. the tab a component is rendered in (via TabIdContext). */
export function useTabById(tabId: string | null): ITab | undefined {
    const derived = useMemo(() => atom((get) => {
        if (!tabId) return undefined;
        return get(tabAtom).tabs.find(t => t.id === tabId);
    }), [tabId]);
    return useAtomValue(derived);
}

export function useActiveTabForPanel(panelId: string): ITab | undefined {
    const derived = useMemo(() => atom((get) => {
        const state = get(tabAtom);
        const panel = state.panels.find(p => p.id === panelId);
        if (!panel?.activeTabId) return undefined;
        return state.tabs.find(t => t.id === panel.activeTabId);
    }), [panelId]);
    return useAtomValue(derived);
}

export function useTabsForPanel(panelId: string): ITab[] {
    const derived = useMemo(() => atom((get) => {
        return get(tabAtom).tabs.filter(t => t.panelId === panelId);
    }), [panelId]);
    return useAtomValue(derived);
}

// Re-export helpers for convenience
export { getTabAction, getTabContentId, getTabMenuHid };

// --- Tab ID Context (plain React Context -- not Jotai state) ---

const TabIdContext = React.createContext<string | null>(null);

export function TabIdProvider({ tabId, children }: { tabId: string; children: React.ReactNode }) {
    return <TabIdContext.Provider value={tabId}>{children}</TabIdContext.Provider>;
}

export function useTabId(): string | null {
    return useContext(TabIdContext);
}

// --- Will Navigate Hooks (per tab, stored outside immer state) ---

type WillNavigateHook = (next: () => void) => void;

const willNavigateHooksMap: Record<string, WillNavigateHook[]> = {};

/**
 * Run willNavigate hooks for a specific tab. Chains hooks sequentially —
 * each hook gets a `next` callback. If a hook doesn't call `next`, navigation is blocked.
 */
export function runWillNavigateHooks(tabId: string, callback: () => void) {
    const hooks = willNavigateHooksMap[tabId];
    if (!hooks || hooks.length === 0) {
        callback();
        return;
    }

    let currentHookIndex = -1;
    const next = () => {
        currentHookIndex++;
        if (currentHookIndex < hooks.length) {
            hooks[currentHookIndex](next);
        } else {
            callback();
        }
    };
    next();
}

/**
 * Register a willNavigate hook for the current tab.
 * Automatically determines the tab ID from TabIdContext.
 * The hook is called before the tab navigates away — call `next()` to allow, or don't to block.
 */
export function useTabWillNavigate(hook: WillNavigateHook) {
    const tabId = useTabId();
    const hookRef = useRef(hook);
    hookRef.current = hook;

    useEffect(() => {
        if (!tabId) return;
        const stableHook: WillNavigateHook = (next) => hookRef.current(next);
        if (!willNavigateHooksMap[tabId]) willNavigateHooksMap[tabId] = [];
        willNavigateHooksMap[tabId].push(stableHook);
        return () => {
            const hooks = willNavigateHooksMap[tabId];
            if (!hooks) return;
            const idx = hooks.indexOf(stableHook);
            if (idx !== -1) hooks.splice(idx, 1);
            if (hooks.length === 0) delete willNavigateHooksMap[tabId];
        };
    }, [tabId]);
}
