import type { IMenu } from "herp-types";
import { useMemo } from "react";
import { useAtomValue } from "jotai";
import { menusAtom } from "./MenuContext";
import { getHid } from "../../utils/helper";

/**
 * @file `useResolvedMenus`: turns the menu references a config carries (its `actions`) into the
 * menus to render — a populated menu as it arrives, a bare hid looked up in the app's menu store;
 * a reference the store does not know is left out.
 */

/** A menu reference as a config carries it: populated, a `{ _hid }` stub or a hid string. */
export type MenuReference = IMenu | { _hid?: unknown } | string | null | undefined;

/** Resolves menu references against the known menus (pure; see {@link useResolvedMenus}). */
export function resolveMenus(actions: ReadonlyArray<MenuReference> | undefined, allMenus: ReadonlyArray<IMenu>): IMenu[] {
    const menus: IMenu[] = [];
    for (const reference of actions ?? []) {
        // Already-populated menu object, or resolve a hid against the store.
        if (reference && typeof reference === "object" && (reference as IMenu).action) {
            menus.push(reference as IMenu);
            continue;
        }
        const hid = getHid(reference) || String((reference as { _hid?: unknown } | null | undefined)?._hid ?? reference ?? "");
        const known = allMenus.find((menu) => String(menu._hid) === hid);
        if (known) menus.push(known);
    }
    return menus;
}

/** The menus behind a config's `actions`, kept stable while neither the references nor the store change. */
export default function useResolvedMenus(actions: ReadonlyArray<MenuReference> | undefined): IMenu[] {
    const allMenus = useAtomValue(menusAtom);
    return useMemo(() => resolveMenus(actions, allMenus), [actions, allMenus]);
}
