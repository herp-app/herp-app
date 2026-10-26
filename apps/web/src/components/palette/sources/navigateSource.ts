import { t } from "../../translation/Translation";
import { registerPaletteSource } from "../registry";
import type { PaletteItem, PaletteSource } from "../types";
import { getHid } from "../../../utils/helper";

const NAV_LIMIT = 6;

/**
 * @file Navigation source: matches loaded menus by label and navigates to the chosen
 * menu. Actions are coupled with their parent ("Order → add") for readability
 * and search; word-based matching; renders the menu icon.
 */
export const navigateSource: PaletteSource = {
    id: "navigate",
    priority: 10,
    instant: true,
    search(query, ctx) {
        const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
        if (words.length === 0) {
            return [];
        }
        const byId = new Map(ctx.menus.map((m) => [getHid(m._hid), m]));

        return ctx.menus
            .map((menu) => {
                // Only launch-from-anywhere actions belong in search. `edit` and
                // `display` bind to a record (contentId) from the surrounding
                // context; opened cold from the palette they just render the
                // "no record" warning, so they must not be searchable.
                const actionable = menu.action?.link || menu.action?.custom;
                if (!actionable || !menu.label) {
                    return undefined;
                }
                const parent = menu.parent ? byId.get(menu.parent.toString()) : undefined;
                const parentLabel = parent?.label ? t(parent.label) : undefined;
                const ownLabel = t(menu.label);
                const label = parentLabel ? `${parentLabel} → ${ownLabel}` : ownLabel;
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
                    execute: () => { ctx.go(menu); },
                } as PaletteItem;
            })
            .filter((item): item is PaletteItem => item !== undefined)
            .slice(0, NAV_LIMIT);
    },
};

registerPaletteSource(navigateSource);
