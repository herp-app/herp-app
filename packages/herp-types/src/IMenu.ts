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
 * One pre-fill instruction for the create-form a menu's `link` action opens:
 * write the resolved `source` into the target form field `field`.
 */
export interface IMenuActionPrefill {
    /** Field name on the link target's entity to pre-fill (e.g. "todo"). */
    field: string;
    /**
     * herp-expression resolved against the data context at click time — so it
     * always reflects the currently shown record. E.g. "{{contentId}}" yields
     * the open document's hid (the timeline's parent). Authored via the pill
     * picker in the menu's prefill editor.
     */
    source: string;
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
    /**
     * Pre-fill the create-form opened by this menu's `link` action. Lives on the
     * menu (not inside `action`) because `action` is a Field__block — only one
     * variant key may be set, so prefill can't be a sibling of link/edit/display.
     */
    prefill?: IMenuActionPrefill[];
}
