import type { IPersona }from "herp-types";

/**
 * @file Shape of the per-person UI state persisted in the browser (localStorage key `ui`): ui mode,
 * persona, menu collapse states, widths, the collapsed sidebar rails and the section a person opened
 * last in each rail, the timeline order, whether
 * hidden empty fields are shown,
 * widget-local settings and the selected tenant.
 */

export interface IUiStateMenu {
    _hid: string;
    collapseOpen: boolean;
}

/** Reading order of every timeline: oldest entry at the top, or the newest. */
export type TimelineOrder = "oldest-first" | "newest-first";

export default interface IUiState {
    uiMode: "user" | "admin";
    persona?: IPersona;
    menus: Array<IUiStateMenu>;
    ui: {
        menuMode: "normal" | "icon";
        menuWidth: number;
        sidebarRightWidth: {
            [key: string]: number;
        }
        /** The sidebar rails shown as their collapsed strip, by layout hid. */
        sidebarRailCollapsed: {
            [layoutHid: string]: boolean;
        }
        /** The section a person opened last in a sidebar rail, by layout hid; `null` = every section closed. */
        sidebarRailOpenSection: {
            [layoutHid: string]: string | null;
        }
        /** Reading order of the timelines; renamed from `timelineOrder` when the default became
         *  newest-first (designer, 2026-11-17), so a value saved without being chosen does not keep
         *  the old default. */
        timelineReadingOrder: TimelineOrder;
        /** Show the fields a display hides because they are empty (one switch for every display). */
        showEmptyFields: boolean;
    };
    widgets: {
        [key: string]: unknown;
    },
    selectedTenant?: string;
}