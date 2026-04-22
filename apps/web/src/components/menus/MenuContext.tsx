import type { IMenu } from 'herp-types';
import { atom } from 'jotai';

/** All loaded menus */
export const menusAtom = atom<IMenu[]>([]);
menusAtom.debugLabel = 'Menus';

/** Merge new menus (no duplicates by _hid) */
export const addMenusAtom = atom(null, (get, set, menus: IMenu[]) => {
    const current = get(menusAtom);
    const newMenus = menus.filter(menu => !current.some(item => menu._hid === item._hid));
    if (newMenus.length > 0) {
        set(menusAtom, [...current, ...newMenus]);
    }
});
addMenusAtom.debugLabel = 'Menus:add';

/** Navigation hooks that must resolve before navigation proceeds */
export const willNavigateHooksAtom = atom<Array<(next: () => void) => void>>([]);
willNavigateHooksAtom.debugLabel = 'Menus:willNavigateHooks';

/** Add a willNavigate hook */
export const addWillNavigateHookAtom = atom(null, (get, set, hook: (next: () => void) => void) => {
    const hooks = get(willNavigateHooksAtom);
    if (!hooks.includes(hook)) {
        set(willNavigateHooksAtom, [...hooks, hook]);
    }
});
addWillNavigateHookAtom.debugLabel = 'Menus:addWillNavigateHook';

/** Remove a willNavigate hook */
export const removeWillNavigateHookAtom = atom(null, (get, set, hook: (next: () => void) => void) => {
    set(willNavigateHooksAtom, get(willNavigateHooksAtom).filter(h => h !== hook));
});
removeWillNavigateHookAtom.debugLabel = 'Menus:removeWillNavigateHook';
