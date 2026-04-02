import type { IMenuAction } from "herp-types";

export interface ITab {
    id: string;
    action: IMenuAction;
    contentId?: string;
    menuHid: string;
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

// --- Reducer Actions ---

type TabNavigateAction = {
    type: "TAB_NAVIGATE";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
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
