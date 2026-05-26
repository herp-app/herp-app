import type { IMenuAction } from "herp-types";

export interface ITabNavEntry {
    menuHid: string;
    action: IMenuAction;
    contentId?: string;
    /** Label resolved at the time of navigation, used for breadcrumb display */
    resolvedLabel?: string;
}

export interface ITab {
    id: string;
    navStack: ITabNavEntry[];
    label?: string;
    breadcrumbOverrides: Record<string, string>;
    panelId: string;
}

export interface ISplitPanel {
    id: string;
    activeTabId: string | null;
    size: number;
}

export interface ITabState {
    tabs: ITab[];
    panels: ISplitPanel[];
    activePanelId: string;
    maximizedPanelId: string | null;
}

// --- Helpers to read current nav entry ---

export function getTabAction(tab: ITab): IMenuAction {
    return tab.navStack[tab.navStack.length - 1].action;
}

export function getTabContentId(tab: ITab): string | undefined {
    return tab.navStack[tab.navStack.length - 1].contentId;
}

export function getTabMenuHid(tab: ITab): string {
    return tab.navStack[tab.navStack.length - 1].menuHid;
}

// --- Reducer Actions ---

type TabNavigateAction = {
    type: "TAB_NAVIGATE";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
    push?: boolean;
    /** When pushing, snapshot the current entry's resolved label for breadcrumb display */
    currentResolvedLabel?: string;
};

type TabNavBackAction = {
    type: "TAB_NAV_BACK";
    toIndex: number;
};

type TabOpenAction = {
    type: "TAB_OPEN";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
};

type TabOpenInSplitAction = {
    type: "TAB_OPEN_IN_SPLIT";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
};

type TabCloseAction = {
    type: "TAB_CLOSE";
    tabId: string;
};

type TabActivateAction = {
    type: "TAB_ACTIVATE";
    tabId: string;
};

type TabReorderAction = {
    type: "TAB_REORDER";
    tabId: string;
    newIndex: number;
};

type TabMoveToPanelAction = {
    type: "TAB_MOVE_TO_PANEL";
    tabId: string;
    targetPanelId: string;
    insertIndex: number;
};

type TabSetLabelAction = {
    type: "TAB_SET_LABEL";
    tabId: string;
    label: string;
};

type TabSetBreadcrumbAction = {
    type: "TAB_SET_BREADCRUMB";
    menuHid: string;
    label: string;
};

type PanelCloseAction = {
    type: "PANEL_CLOSE";
    panelId: string;
};

type PanelResizeAction = {
    type: "PANEL_RESIZE";
    sizes: Record<string, number>;
};

type PanelToggleMaximizeAction = {
    type: "PANEL_TOGGLE_MAXIMIZE";
    panelId: string;
};

type PanelFocusAction = {
    type: "PANEL_FOCUS";
    panelId: string;
};

type TabRestoreAction = {
    type: "TAB_RESTORE";
    state: ITabState;
};

export type TabAction =
    | TabNavigateAction
    | TabNavBackAction
    | TabOpenAction
    | TabOpenInSplitAction
    | TabCloseAction
    | TabActivateAction
    | TabReorderAction
    | TabMoveToPanelAction
    | TabSetLabelAction
    | TabSetBreadcrumbAction
    | PanelCloseAction
    | PanelResizeAction
    | PanelToggleMaximizeAction
    | PanelFocusAction
    | TabRestoreAction;
