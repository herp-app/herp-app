import type { IMenu } from "herp-types";
import { getHid } from "../../utils/helper";

/**
 * @file How two menus of the tab navigation relate: whether a menu is a direct child of another one
 * (useTabNavigate pushes it onto the tab's nav stack then, instead of replacing the stack). A menu
 * from the menu list carries its parent as a hid; a row or header action of a view or display
 * carries it populated (the view read expands it), so the parent is compared by its hid.
 */

/**
 * Check if targetMenu is a direct child of the menu identified by currentMenuHid.
 */
export function isDirectChildMenu(targetMenu: IMenu, currentMenuHid: string): boolean {
    return getHid(targetMenu.parent) === currentMenuHid;
}
