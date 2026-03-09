import type { IMenu, IPersona } from 'herp-types';

export interface IMenuTreeNode {
    menu: IMenu;
    children: IMenuTreeNode[];
}

/**
 * Builds a tree from a flat list of menus starting from a root menu ID.
 */
export function getMenuTree(menus: IMenu[], rootMenuId: string, includeHidden = true): IMenuTreeNode[] {
    const childrenOf = (parentId: string): IMenuTreeNode[] => {
        return menus
            .filter(m => m.parent === parentId)
            .filter(m => includeHidden || !m.hiddenInLeftSidebar)
            .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0))
            .map(menu => ({
                menu,
                children: childrenOf(menu._hid),
            }));
    };

    return childrenOf(rootMenuId);
}

/**
 * Returns all menus belonging to a persona via its primaryMenu tree (parent chain).
 */
export function getMenusForPersona(menus: IMenu[], persona: IPersona): IMenu[] {
    const result: IMenu[] = [];
    const collect = (parentId: string) => {
        const children = menus.filter(m => m.parent === parentId);
        for (const child of children) {
            result.push(child);
            collect(child._hid);
        }
    };
    collect(persona.primaryMenu);
    return result;
}

/**
 * Returns all descendant IDs of a given menu (not including the menu itself).
 */
export function getDescendantIds(menus: IMenu[], menuId: string): string[] {
    const result: string[] = [];
    const collect = (parentId: string) => {
        for (const menu of menus) {
            if (menu.parent === parentId) {
                result.push(menu._hid);
                collect(menu._hid);
            }
        }
    };
    collect(menuId);
    return result;
}

/**
 * Flattens a tree back to a flat list of menus.
 */
export function flattenTree(nodes: IMenuTreeNode[]): IMenu[] {
    const result: IMenu[] = [];
    const walk = (items: IMenuTreeNode[]) => {
        for (const node of items) {
            result.push(node.menu);
            walk(node.children);
        }
    };
    walk(nodes);
    return result;
}

/**
 * Returns the root menu ID for a given menu by walking up the parent chain.
 */
export function getRootMenuId(menus: IMenu[], menuId: string): string {
    const menu = menus.find(m => m._hid === menuId);
    if (!menu || !menu.parent) return menuId;
    return getRootMenuId(menus, menu.parent);
}

/**
 * Finds which persona a menu belongs to by walking up its parent chain
 * and matching against persona.primaryMenu.
 */
export function findPersonaForMenu(menus: IMenu[], personas: IPersona[], menuId: string): IPersona | undefined {
    const rootId = getRootMenuId(menus, menuId);
    // The root's parent should be the persona's primaryMenu
    const rootMenu = menus.find(m => m._hid === rootId);
    const primaryMenuId = rootMenu?.parent ?? rootId;
    return personas.find(p => p.primaryMenu === primaryMenuId);
}
