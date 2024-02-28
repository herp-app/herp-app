import IPersona from "../components/app/IPersona";
import { IFilter } from "../components/filter/IFilter";

export type HerpId = string | { _hid: string };


export interface IValues {
    _hid: HerpId,
    [keys: string]: unknown;
}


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
}

export interface IListResponse<T> {
    length: number;
    data: Array<T>;
}

export interface IListSort {
    [key: string]: 1 | -1;
}

export interface IQuery {
    sort?: IListSort;
    skip?: number;
    limit?: number;
    filter?: IFilter;
    populateLevel?: number;
    populate?: Array<string>;
};