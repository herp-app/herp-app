import type { IValues } from "./general.js";

export interface IMenuLink extends IValues {
    type: string;
    bundle: string;
    name: string;
}

export interface IMenuAction extends IValues {
    link?: IMenuLink;
    edit?: IMenuLink;
    display?: IMenuLink;
    delete?: boolean;
    custom?: string;
}

/**
 *  Interface for Menu Configuration
 */
export interface IMenu {
    _hid: string;
    type: "menu";
    bundle: string;
    name: string;
    label: string;
    tabLabel?: string;
    tooltip?: string;
    icon?: string;
    parent?: string;
    weight?: number;
    action: IMenuAction;
    hiddenInLeftSidebar?: boolean;
}
