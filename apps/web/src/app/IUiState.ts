import type { IPersona }from "herp-types";

export interface IUiStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

/** Reading order of every timeline: oldest entry at the top, or the newest. */
export type TimelineOrder = "oldest-first" | "newest-first";

export default interface IUiState {
    uiMode: "user" | "admin";
    persona?: IPersona;
    menus: Array<IUiStateMenu>;
    ui: {
        menuMode: "normal" | "icon";
        menuWidth: number;
        sidebarRightWidth: {
            [key: string]: number;
        }
        timelineOrder: TimelineOrder;
    };
    widgets: {
        [key: string]: unknown;
    },
    selectedTenant?: string;
}