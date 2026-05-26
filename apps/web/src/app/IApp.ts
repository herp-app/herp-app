import type { IPersona }from "herp-types";

export interface IAppStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

export default interface IAppState {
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
    selectedTenant?: string;
}