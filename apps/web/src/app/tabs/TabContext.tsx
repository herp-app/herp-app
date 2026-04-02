import type { ITab, ITabState, ISplitPanel, TabAction } from "./ITab";
import React from "react";
import { createContainer } from "react-tracked";
import produce from "immer";
import { saveTabState, loadTabState, getDefaultTabState, DEFAULT_PANEL_ID } from "./tabLocalStorage";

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

function createTab(action: TabAction & { type: "TAB_OPEN" | "TAB_OPEN_IN_SPLIT" | "TAB_NAVIGATE" }, panelId: string): ITab {
    return {
        id: crypto.randomUUID(),
        action: action.action,
        contentId: action.contentId,
        menuHid: action.menuHid,
        breadcrumbOverrides: {},
        panelId,
    };
}

// --- Reducer ---

const reducer = (state: ITabState, action: TabAction): ITabState => {
    const newState = produce(state, (draft) => {
        switch (action.type) {
            case "TAB_NAVIGATE": {
                const panel = draft.panels.find(p => p.id === draft.activePanelId);
                if (!panel) break;

                if (panel.activeTabId) {
                    // Update existing active tab
                    const tab = draft.tabs.find(t => t.id === panel.activeTabId);
                    if (tab) {
                        tab.action = action.action;
                        tab.contentId = action.contentId;
                        tab.menuHid = action.menuHid;
                        tab.breadcrumbOverrides = {};
                    }
                } else {
                    // No active tab — create one
                    const newTab = createTab(action, panel.id);
                    draft.tabs.push(newTab);
                    panel.activeTabId = newTab.id;
                }
                break;
            }

            case "TAB_OPEN": {
                const panel = draft.panels.find(p => p.id === draft.activePanelId);
                if (!panel) break;

                const newTab = createTab(action, panel.id);
                draft.tabs.push(newTab);
                panel.activeTabId = newTab.id;
                break;
            }

            case "TAB_OPEN_IN_SPLIT": {
                if (draft.panels.length >= 2) {
                    // Already at max panels — open in the other panel instead
                    const otherPanel = draft.panels.find(p => p.id !== draft.activePanelId);
                    if (!otherPanel) break;
                    const newTab = createTab(action, otherPanel.id);
                    draft.tabs.push(newTab);
                    otherPanel.activeTabId = newTab.id;
                    draft.activePanelId = otherPanel.id;
                } else {
                    // Create new panel
                    const newPanelId = crypto.randomUUID();
                    const newTab = createTab(action, newPanelId);
                    draft.tabs.push(newTab);

                    // Halve existing panel sizes
                    for (const panel of draft.panels) {
                        panel.size = 50;
                    }

                    draft.panels.push({
                        id: newPanelId,
                        activeTabId: newTab.id,
                        size: 50,
                    });
                    draft.activePanelId = newPanelId;
                }
                break;
            }

            case "TAB_CLOSE": {
                const tabIndex = draft.tabs.findIndex(t => t.id === action.tabId);
                if (tabIndex === -1) break;

                const tab = draft.tabs[tabIndex];
                const panelTabs = getTabsForPanel(draft, tab.panelId);
                const panel = draft.panels.find(p => p.id === tab.panelId);

                // Remove the tab
                draft.tabs.splice(tabIndex, 1);

                // Update active tab for the panel
                if (panel && panel.activeTabId === action.tabId) {
                    const remainingTabs = panelTabs.filter(t => t.id !== action.tabId);
                    if (remainingTabs.length > 0) {
                        // Activate the next tab, or the previous if it was the last
                        const closedIndex = panelTabs.findIndex(t => t.id === action.tabId);
                        const nextIndex = Math.min(closedIndex, remainingTabs.length - 1);
                        panel.activeTabId = remainingTabs[nextIndex].id;
                    } else {
                        panel.activeTabId = null;

                        // Close empty panel if there's another one
                        if (draft.panels.length > 1) {
                            const panelIndex = draft.panels.findIndex(p => p.id === panel.id);
                            draft.panels.splice(panelIndex, 1);

                            // Remaining panel gets full size
                            if (draft.panels.length === 1) {
                                draft.panels[0].size = 100;
                            }

                            // Fix activePanelId
                            if (draft.activePanelId === panel.id) {
                                draft.activePanelId = draft.panels[0].id;
                            }

                            // Fix maximizedPanelId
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

                // Remove from current position
                const [removed] = panelTabs.splice(currentPanelIndex, 1);
                // Insert at new position
                panelTabs.splice(action.newIndex, 0, removed);

                // Rebuild tabs array preserving tabs from other panels
                const otherTabs = draft.tabs.filter(t => t.panelId !== tab.panelId);
                const reorderedPanelTabs = panelTabs.map(entry => entry.tab);

                // Find where the first tab of this panel was and insert there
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

                // Update source panel active tab
                if (sourcePanel && sourcePanel.activeTabId === action.tabId) {
                    const remaining = draft.tabs.filter(t => t.panelId === oldPanelId && t.id !== action.tabId);
                    sourcePanel.activeTabId = remaining.length > 0 ? remaining[0].id : null;

                    // Close empty panel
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

                // Activate in target panel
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

            case "TAB_SET_BREADCRUMB": {
                const activeTab = getActiveTab(draft);
                if (activeTab) {
                    activeTab.breadcrumbOverrides[action.menuHid] = action.label;
                }
                break;
            }

            case "PANEL_CLOSE": {
                if (draft.panels.length <= 1) break;

                const panelIndex = draft.panels.findIndex(p => p.id === action.panelId);
                if (panelIndex === -1) break;

                // Move tabs to the other panel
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

                // If the remaining panel had no active tab, activate one from moved tabs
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
                    // Restore: reset to equal sizes
                    draft.maximizedPanelId = null;
                    for (const panel of draft.panels) {
                        panel.size = 50;
                    }
                } else {
                    // Maximize: 90/10 split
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

    saveTabState(newState);
    return newState;
};

// --- Container ---

const initialState: ITabState = loadTabState() ?? getDefaultTabState();

const useValue = () => React.useReducer(reducer, initialState);

export const {
    Provider: TabProvider,
    useTrackedState: useTabState,
    useUpdate: useTabDispatch,
} = createContainer(useValue);

// --- Derived Hooks ---

export function useActiveTab(): ITab | undefined {
    const state = useTabState();
    const panel = state.panels.find(p => p.id === state.activePanelId);
    if (!panel?.activeTabId) return undefined;
    return state.tabs.find(t => t.id === panel.activeTabId);
}

export function useActiveTabForPanel(panelId: string): ITab | undefined {
    const state = useTabState();
    const panel = state.panels.find(p => p.id === panelId);
    if (!panel?.activeTabId) return undefined;
    return state.tabs.find(t => t.id === panel.activeTabId);
}

export function useTabsForPanel(panelId: string): ITab[] {
    const state = useTabState();
    return state.tabs.filter(t => t.panelId === panelId);
}

export function useTabBreadcrumb() {
    const dispatch = useTabDispatch();
    return (menuHid: string, label: string) => {
        dispatch({ type: "TAB_SET_BREADCRUMB", menuHid, label });
    };
}
