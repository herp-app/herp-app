import type { FieldPath, IMenu } from "herp-types";

/**
 * @file Helpers of the menus: the route path of a menu (`getPathFromMenu`), the menus along a
 * route path (`getMenusFromPath`), and the entries the left menu shows below a menu
 * (`visibleChildrenOf`).
 */

/**
 * The children of the menu `parentHid` the left menu shows: those not hidden in the left sidebar,
 * sorted by `weight` ascending like the Menu Designer (equal weights keep their order). A group
 * heading with none of them is left out.
 */
export function visibleChildrenOf(menus: ReadonlyArray<IMenu>, parentHid: string): IMenu[] {
    return menus
        .filter((menu) => menu.parent === parentHid && menu.hiddenInLeftSidebar !== true)
        .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));
}


export function getPathFromMenu(menu: IMenu, menuList: Array<IMenu>): FieldPath {
    let paths: FieldPath[] = [];

    const runner = (menuIdToFind: string, path: FieldPath) => {
        const foundMenu = menuList.find(item => item._hid === menuIdToFind);
        if (!foundMenu) {
            return;
        }

        // add path at the beginning to complete the path array
        path.unshift(foundMenu.name);

        // resolve path chain upwards via parent
        if (foundMenu.parent) {
            runner(foundMenu.parent, [...path]);
        }

        // Runner arrived the root when no parent is set anymore.
        if (!foundMenu?.parent) {
            paths.push(path);
        }
    }
    
    runner(menu._hid, []);

    // When multiple parents are available, which one to choose?
    // The idea is to look if a name is inside the path. if yes this path is to priories
    let maxCorrect = 0;
    let maxIndex = 0;
    const location = window.location.pathname.split("/");
    paths.forEach((value, index) => {
        let myMax = 0;
        value.forEach((p, i) => {
            if (location[i + 1] && location[i + 1] === p) { // plus one because the array has always an empty string at index 0 due to the leading / of the path
                myMax++;
            }
        });

        if (myMax > maxCorrect) {
            maxCorrect = myMax;
            maxIndex = index;
        }
    });
    
    return paths[maxIndex];
}


export function getMenusFromPath(menus: Array<IMenu>, path: FieldPath, options?: {exactMatch: boolean}) {

    let matchedElements: Array<IMenu> = [];

    // find each menu for each path element
    path.forEach((p, index) => {
        
        // the first element without parents filled
        if (matchedElements.length === 0) {
            const match = menus.find(item => item.name === p && !item.parent);

            if (match) {
                matchedElements[index] = match;
            }
            return;
        }
        const prevMatch = matchedElements[index - 1];
        if (!prevMatch) return;
        const menu = menus.find(item => item.name === p && item.parent === prevMatch._hid);
        if (menu) {
            matchedElements[index] = menu;
        }
    });

    // if options tell to return only exact matches check if the result is exact
    if (options?.exactMatch && matchedElements.length < path.length) {
        return undefined;
    }


    return matchedElements;
}