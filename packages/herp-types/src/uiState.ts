import type { IPersona } from "./IPersona.js";

export interface IUiStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

export interface IUiState {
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
}