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
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) {
            return [];
        }
        const byId = new Map(menusRef.current.map((m) => [m._hid?.toString(), m]));

        return menusRef.current
            .map((menu) => {
                const actionable = menu.action?.link || menu.action?.edit || menu.action?.display || menu.action?.custom;
                if (!actionable || !menu.label) {
                    return undefined;
                }
                // Couple an action with its parent so generic action labels
                // (e.g. "add") become "Order → add" — readable and searchable.
                const parent = menu.parent ? byId.get(menu.parent.toString()) : undefined;
                const parentLabel = parent?.label ? t(parent.label) : undefined;
                const ownLabel = t(menu.label);
                const label = parentLabel ? `${parentLabel} → ${ownLabel}` : ownLabel;
                // All query words must appear somewhere in parent + own label.
                const haystack = `${parentLabel ?? ""} ${ownLabel} ${menu.label}`.toLowerCase();
                if (!words.every((w) => haystack.includes(w))) {
                    return undefined;
                }
                return {
                    id: menu._hid,
                    label,
                    sublabel: t("Navigation"),
                    group: "Navigation",
                    iconName: menu.icon || parent?.icon,
                    execute: () => { goRef.current(menu); },
                } as PaletteItem;
            })
            .filter((item): item is PaletteItem => item !== undefined)
            .slice(0, NAV_LIMIT);
    }, []);

    return useMemo(() => ({ id: "navigate", search }), [search]);
}
