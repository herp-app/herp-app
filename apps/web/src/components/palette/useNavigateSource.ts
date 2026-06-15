import { useCallback, useMemo, useRef } from "react";
import { useAtomValue } from "jotai";
import { menusAtom } from "../menus/MenuContext";
import { t } from "../translation/Translation";
import useTabNavigate from "../../app/tabs/useTabNavigate";
import type { PaletteItem, PaletteSource } from "./types";

const NAV_LIMIT = 6;

/**
 * Palette source for navigation: matches loaded menus by label and navigates to
 * the chosen menu. Purely client-side (no search index) — direct registry lookup.
 */
export default function useNavigateSource(): PaletteSource {
    const menus = useAtomValue(menusAtom);
    const { go } = useTabNavigate();
    const menusRef = useRef(menus);
    menusRef.current = menus;
    const goRef = useRef(go);
    goRef.current = go;

    const search = useCallback(async (query: string): Promise<PaletteItem[]> => {
        const q = query.trim().toLowerCase();
        if (!q) {
            return [];
        }
        return menusRef.current
            .filter((menu) => {
                const actionable = menu.action?.link || menu.action?.display || menu.action?.custom;
                if (!actionable || !menu.label) {
                    return false;
                }
                // Match against the translated label (and the raw key as a fallback)
                // so a query in the user's language finds the menu.
                const translated = t(menu.label).toLowerCase();
                return translated.includes(q) || menu.label.toLowerCase().includes(q);
            })
            .slice(0, NAV_LIMIT)
            .map((menu) => ({
                id: menu._hid,
                label: t(menu.label),
                sublabel: t("Navigation"),
                group: "Navigation",
                execute: () => { goRef.current(menu); },
            }));
    }, []);

    return useMemo(() => ({ id: "navigate", search }), [search]);
}
