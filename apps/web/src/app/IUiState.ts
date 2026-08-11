import type { IPersona }from "herp-types";

export interface IUiStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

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
    };
    widgets: {
        [key: string]: unknown;
    },
    selectedTenant?: string;
}