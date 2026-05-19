import type { IPersona } from "./IPersona.js";

export interface IAppStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

export interface IAppState {
    appMode: "user" | "admin";
    persona?: IPersona;
    menus: Array<IAppStateMenu>;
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