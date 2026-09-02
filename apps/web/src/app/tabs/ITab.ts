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
    /**
     * Per-tab back history: snapshots of the navStack taken BEFORE each
     * navigation that changed it (push, replace AND breadcrumb pops). The
     * browser-Back trap restores the most recent snapshot — unlike the
     * navStack (which is the breadcrumb drill-down chain and gets REPLACED
     * on sibling navigation), this is a real chronological history.
     * Size-capped; absent on tabs stored before the field existed.
     */
    backHistory?: ITabNavEntry[][];
    label?: string;
    breadcrumbOverrides: Record<string, string>;
    panelId: string;
    /**
     * Left-sidebar menu expansion state, keyed by menu hid. Per-tab so a
     * user can keep different parts of the menu tree open in different
     * tabs without the global state flipping under them on every switch.
     * `undefined` (key absent) falls back to the default-expanded behavior
     * that's the user's first impression of any unseen menu.
     */
    expandedMenus?: Record<string, boolean>;
    /**
     * The persona snapshot active when the tab was opened or last
     * navigated. Lets multi-pane / multi-tab workflows keep one pane on
     * persona A and another on persona B — focusing a pane restores its
     * tab's persona globally so the left sidebar shows the right menu
     * tree. Missing on tabs created before this field existed; the
     * sync effect treats absent as "leave personaAtom alone".
     */
    personaHid?: string;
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
    /** Persona active at dispatch time. Stored on the tab so a focus
     *  swap can re-activate it. */
    personaHid?: string;
};

type TabNavBackAction = {
    type: "TAB_NAV_BACK";
    toIndex: number;
};

/** Restore the active tab's most recent backHistory snapshot (browser-Back trap). */
type TabHistoryBackAction = {
    type: "TAB_HISTORY_BACK";
};

/**
 * Promote the active tab's current entry from a create form to the edit of
 * the just-saved record: replaces the top navStack entry's menu/action with
 * the entity's edit menu and pins the new contentId. Snapshots to
 * backHistory (so browser-Back returns to the create), resets label/URL.
 */
type TabPromoteToEditAction = {
    type: "TAB_PROMOTE_TO_EDIT";
    menuHid: string;
    action: IMenuAction;
    contentId: string;
};

type TabOpenAction = {
    type: "TAB_OPEN";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
    personaHid?: string;
    /** false = open in the background (the tab appears in the bar but the
     *  user's view does not switch). Default true. */
    focus?: boolean;
};

type TabOpenInSplitAction = {
    type: "TAB_OPEN_IN_SPLIT";
    action: IMenuAction;
    menuHid: string;
    contentId?: string;
    personaHid?: string;
    /** false = open without switching the active panel/tab. Default true. */
    focus?: boolean;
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

type TabSetMenuExpansionAction = {
    type: "TAB_SET_MENU_EXPANSION";
    menuHid: string;
    expanded: boolean;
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
    | TabHistoryBackAction
    | TabPromoteToEditAction
    | TabOpenAction
    | TabOpenInSplitAction
    | TabCloseAction
    | TabActivateAction
    | TabReorderAction
    | TabMoveToPanelAction
    | TabSetLabelAction
    | TabSetBreadcrumbAction
    | TabSetMenuExpansionAction
    | PanelCloseAction
    | PanelResizeAction
    | PanelToggleMaximizeAction
    | PanelFocusAction
    | TabRestoreAction;
