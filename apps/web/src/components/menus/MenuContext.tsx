import type { IMenu } from 'herp-types';
import { atom } from 'jotai';
import { getHid } from '../../utils/helper';

/**
 * @file Jotai atoms of the menus. They hold the loaded menus, register the static admin menus,
 * sync the menus from the backend and keep the hooks that run before a navigation.
 */

/** All loaded menus */
export const menusAtom = atom<IMenu[]>([]);
menusAtom.debugLabel = 'Menus';

/** Hids of statically-registered menus (the hardcoded admin menus) that have
 *  no backend record. A backend sync must preserve them, otherwise replacing
 *  the list with the backend-only fetch would drop them. */
export const staticMenuHidsAtom = atom<Set<string>>(new Set<string>());
staticMenuHidsAtom.debugLabel = 'Menus:staticHids';

/** Register static (non-backend) menus: record their hids as preserved and
 *  upsert the menus themselves (replace-by-hid, append new). Idempotent. */
export const registerStaticMenusAtom = atom(null, (get, set, menus: IMenu[]) => {
    const hids = new Set(get(staticMenuHidsAtom));
    let hidsChanged = false;
    for (const m of menus) {
        const hid = getHid(m);
        if (hid && !hids.has(hid)) { hids.add(hid); hidsChanged = true; }
    }
    if (hidsChanged) set(staticMenuHidsAtom, hids);

    const current = get(menusAtom);
    const incomingByHid = new Map<string, IMenu>();
    for (const m of menus) {
        const hid = getHid(m);
        if (hid) incomingByHid.set(hid, m);
    }
    const replaced = current.map(item => {
        const hid = getHid(item);
        const next = hid ? incomingByHid.get(hid) : undefined;
        if (next) incomingByHid.delete(hid);
        return next ?? item;
    });
    const appended = Array.from(incomingByHid.values());
    if (appended.length === 0 && replaced.every((m, i) => m === current[i])) return;
    set(menusAtom, [...replaced, ...appended]);
});
registerStaticMenusAtom.debugLabel = 'Menus:registerStatic';

/** Replace the backend-sourced menus with a fresh fetch — so deleted menus
 *  actually disappear — while preserving statically-registered (admin) menus.
 *  Backend and static hids are disjoint, so a plain concat is conflict-free. */
export const syncBackendMenusAtom = atom(null, (get, set, backend: IMenu[]) => {
    const staticHids = get(staticMenuHidsAtom);
    const current = get(menusAtom);
    const preserved = current.filter(m => staticHids.has(getHid(m)));
    const next = [...backend, ...preserved];
    if (next.length === current.length && next.every((m, i) => m === current[i])) return;
    set(menusAtom, next);
});
syncBackendMenusAtom.debugLabel = 'Menus:syncBackend';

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
