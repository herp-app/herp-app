import type { IMenu } from "herp-types";
import { getHid } from "../../utils/helper";

/**
 * @file How two menus of the tab navigation relate: whether a menu is a direct child of another one
 * (useTabNavigate pushes it onto the tab's nav stack then, instead of replacing the stack). A menu
 * from the menu list carries its parent as a hid; a row or header action of a view or display
 * carries it populated (the view read expands it), so the parent is compared by its hid.
 * A menu that shows the same view or display as the target's parent (the same list reachable
 * from two places in the menu tree) counts as that parent too.
 */

/**
 * Check if targetMenu is a direct child of the menu identified by currentMenuHid.
 */
export function isDirectChildMenu(targetMenu: IMenu, currentMenuHid: string): boolean {
    return getHid(targetMenu.parent) === currentMenuHid;
}

/** The hid of the page a menu opens (link / display / edit / custom arm), "" without one. */
function getMenuTargetHid(menu: IMenu | undefined): string {
    const action = menu?.action;
    if (!action) return "";
    if (action.link) return `link:${getHid(action.link)}`;
    if (action.display) return `display:${getHid(action.display)}`;
    if (action.edit) return `edit:${getHid(action.edit)}`;
    if (action.custom) return `custom:${action.custom}`;
    return "";
}

/**
 * Check if targetMenu belongs under the menu identified by currentMenuHid: a direct child, or a
 * child of another menu that opens the same page as the current one (e.g. one order list linked
 * both in "Order management" and in "General", with the show menu under only one of them).
 */
export function isChildOfMenu(targetMenu: IMenu, currentMenuHid: string, allMenus: ReadonlyArray<IMenu>): boolean {
    if (isDirectChildMenu(targetMenu, currentMenuHid)) return true;
    const parentHid = getHid(targetMenu.parent);
    if (!parentHid) return false;
    const currentTarget = getMenuTargetHid(allMenus.find((m) => getHid(m._hid) === currentMenuHid));
    if (!currentTarget) return false;
    const parentTarget = getMenuTargetHid(allMenus.find((m) => getHid(m._hid) === parentHid));
    return parentTarget === currentTarget;
}
