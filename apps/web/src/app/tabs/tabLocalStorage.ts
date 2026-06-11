import type { ITabState } from "./ITab";

const LOCAL_STORAGE_KEY = "tabs";

export const DEFAULT_PANEL_ID = "main";

export function getDefaultTabState(): ITabState {
    return {
        tabs: [],
        panels: [{ id: DEFAULT_PANEL_ID, activeTabId: null, size: 100 }],
        activePanelId: DEFAULT_PANEL_ID,
        maximizedPanelId: null,
    };
}

export function saveTabState(state: ITabState): void {
    try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
    } catch {
        // localStorage full or unavailable — silently ignore
    }
}

export function loadTabState(): ITabState | null {
    try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as ITabState;

        // Basic structural validation
        if (!Array.isArray(parsed.tabs) || !Array.isArray(parsed.panels) || parsed.panels.length === 0) {
            return null;
        }

        // Consistency checks — older serialized states may reference panels/tabs
        // that no longer exist or are orphaned. A bad state here makes the whole
        // SplitContainer render empty until the user creates a new split.
        const panelIds = new Set(parsed.panels.map(p => p.id));
        if (!panelIds.has(parsed.activePanelId)) return null;
        if (parsed.tabs.some(t => !panelIds.has(t.panelId))) return null;

        const tabIds = new Set(parsed.tabs.map(t => t.id));
        if (parsed.panels.some(p => p.activeTabId && !tabIds.has(p.activeTabId))) return null;

        return parsed;
    } catch {
        return null;
    }
}

/**
 * Validates restored tab state against the current menu list.
 * Removes tabs whose menuHid no longer exists in the menus.
 * Returns null if no valid tabs remain.
 */
export function validateTabState(state: ITabState, menuHids: Set<string>): ITabState | null {
    const validTabs = state.tabs.filter(tab => {
        // Validate all navStack entries have valid menus. Synthetic menuHids
        // (`__content__…` menu-less deep-links, `__custom__…` hardcoded pages)
        // don't map to a real menu but are still restorable from their action,
        // so they pass.
        if (!tab.navStack || tab.navStack.length === 0) return false;
        return tab.navStack.every(entry => menuHids.has(entry.menuHid) || entry.menuHid.startsWith("__"));
    });

    if (validTabs.length === 0) {
        return null;
    }

    // Rebuild panels: keep only panels that still have tabs
    const panelIdsWithTabs = new Set(validTabs.map(t => t.panelId));
    let panels = state.panels.filter(p => panelIdsWithTabs.has(p.id));

    // Ensure at least one panel exists
    if (panels.length === 0) {
        panels = [{ id: DEFAULT_PANEL_ID, activeTabId: null, size: 100 }];
        validTabs.forEach(t => { t.panelId = DEFAULT_PANEL_ID; });
    }

    // Fix activeTabId per panel — must point to a valid tab in that panel
    for (const panel of panels) {
        const panelTabs = validTabs.filter(t => t.panelId === panel.id);
        if (panelTabs.length === 0) {
            panel.activeTabId = null;
        } else if (!panelTabs.some(t => t.id === panel.activeTabId)) {
            panel.activeTabId = panelTabs[0].id;
        }
    }

    // Fix activePanelId
    const activePanelId = panels.some(p => p.id === state.activePanelId)
        ? state.activePanelId
        : panels[0].id;

    // Fix maximizedPanelId
    const maximizedPanelId = state.maximizedPanelId && panels.some(p => p.id === state.maximizedPanelId)
        ? state.maximizedPanelId
        : null;

    return {
        tabs: validTabs,
        panels,
        activePanelId,
        maximizedPanelId,
    };
}
