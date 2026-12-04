import type { IValues } from "./general.js";

/**
 * @file Shared contracts of a menu: its configuration document, the action it runs (a link, an edit
 * or display page, a delete, a custom action or a workflow) and the pre-fill of a create form. A
 * menu of a feature names it in `feature`.
 */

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
    workflow?: IMenuActionWorkflow;
}

/**
 * Menu action arm that starts a workflow through one of its menu-trigger
 * nodes. The button pulls its data (current user, contentId) from the data
 * context where it is rendered and disables itself when the trigger's
 * entity gate does not match.
 */
export interface IMenuActionWorkflow extends IValues {
    /** Workflow hid (standard reference storage). */
    workflow: string;
    /** `key` of the menu-trigger node; omissible while the workflow has
     *  exactly one menu trigger. */
    trigger?: string;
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
    /** The hid of the feature the menu belongs to. Without it the menu is part of the core of its bundle. */
    feature?: string;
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
