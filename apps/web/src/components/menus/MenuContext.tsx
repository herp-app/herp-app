import type { IMenu } from 'herp-types';
import { atom } from 'jotai';

/** All loaded menus */
export const menusAtom = atom<IMenu[]>([]);
menusAtom.debugLabel = 'Menus';

/** Upsert menus into the atom — replace entries with matching `_hid`
 *  and append the rest. Without the replace step, edits to an existing
 *  menu (label/icon/parent/action change) coming back from the API
 *  refetch would be silently dropped, leaving the sidebar pinned to the
 *  shape captured at first load. */
export const addMenusAtom = atom(null, (get, set, menus: IMenu[]) => {
    const current = get(menusAtom);
    const incomingByHid = new Map<string, IMenu>();
    for (const m of menus) {
        const hid = m && m._hid != null ? String(m._hid) : '';
        if (hid) incomingByHid.set(hid, m);
    }
    const replaced = current.map(item => {
        const hid = item && item._hid != null ? String(item._hid) : '';
        const next = hid ? incomingByHid.get(hid) : undefined;
        if (next) incomingByHid.delete(hid);
        return next ?? item;
    });
    const appended = Array.from(incomingByHid.values());
    if (appended.length === 0 && replaced.every((m, i) => m === current[i])) return;
    set(menusAtom, [...replaced, ...appended]);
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
