import type IUiState from './IUiState';
import type { IUiStateMenu, TimelineOrder } from './IUiState';
import { atom } from 'jotai';
import _ from "lodash";

/**
 * @file Global app UI atoms (ui mode, persona, palette, menus, widths, the sidebar rails' collapsed
 * state and open section, timeline order, show-empty
 * fields, widgets, tenant) seeded from and persisted to localStorage, with their action atoms and the
 * reset of all persisted UI state; plus the unpersisted device kind (phone app or desktop) the
 * mobile entry sets.
 */

const localStorageKey = "ui";

const stored: Partial<IUiState> = JSON.parse(
    localStorage.getItem(localStorageKey) ?? "{}"
);

const defaults: IUiState = {
    uiMode: "user",
    persona: undefined,
    menus: [],
    ui: {
        menuMode: "normal",
        menuWidth: 300,
        sidebarRightWidth: {},
        sidebarRailCollapsed: {},
        sidebarRailOpenSection: {},
        // Newest first, the comment box on top, as on the boards (designer, 2026-11-17).
        timelineReadingOrder: "newest-first",
        showEmptyFields: false,
    },
    widgets: {},
};

const initial: IUiState = _.merge({}, defaults, stored);

// --- Individual Atoms ---

export const uiModeAtom = atom<IUiState["uiMode"]>(initial.uiMode);
uiModeAtom.debugLabel = 'Ui:mode';

export const personaAtom = atom<IUiState["persona"]>(initial.persona);
personaAtom.debugLabel = 'App:persona';

/** Whether the global command palette (⌘K) is open. */
export const paletteOpenAtom = atom<boolean>(false);
paletteOpenAtom.debugLabel = 'App:paletteOpen';

/** Collapse state per menu (by _hid) */
export const appMenusAtom = atom<IUiStateMenu[]>(initial.menus);
appMenusAtom.debugLabel = 'App:menus';

export const menuUiAtom = atom<{ menuMode: "normal" | "icon"; menuWidth: number }>({
    menuMode: initial.ui.menuMode,
    menuWidth: initial.ui.menuWidth,
});
menuUiAtom.debugLabel = 'App:menuUi';

export const sidebarRightWidthAtom = atom<{ [key: string]: number }>(initial.ui.sidebarRightWidth);
sidebarRightWidthAtom.debugLabel = 'App:sidebarRightWidth';

/** The sidebar rails a person collapsed to their strip, by layout hid (see `LayoutSidebarRail`). */
export const sidebarRailCollapsedAtom = atom<{ [layoutHid: string]: boolean }>(initial.ui.sidebarRailCollapsed);
sidebarRailCollapsedAtom.debugLabel = 'App:sidebarRailCollapsed';

/** The section a person opened last in a sidebar rail, by layout hid; `null` = every section closed
 *  (see `SidebarRailFrame`). A rail without an entry opens its first section. */
export const sidebarRailOpenSectionAtom = atom<{ [layoutHid: string]: string | null }>(initial.ui.sidebarRailOpenSection);
sidebarRailOpenSectionAtom.debugLabel = 'App:sidebarRailOpenSection';

export const widgetsAtom = atom<{ [key: string]: unknown }>(initial.widgets);
widgetsAtom.debugLabel = 'App:widgets';

/** Reading order of every timeline (one setting for all of them, set through a
 *  timeline's own settings popover). */
export const timelineOrderAtom = atom<TimelineOrder>(initial.ui.timelineReadingOrder);
timelineOrderAtom.debugLabel = 'App:timelineOrder';

/** Show the fields a display hides because they are empty (S7): one per-person switch for every
 *  display with `hideEmptyFields`, set through the toggle in the display's header. */
export const showEmptyFieldsAtom = atom<boolean>(initial.ui.showEmptyFields);
showEmptyFieldsAtom.debugLabel = 'App:showEmptyFields';

/** Hide non-human users (apps, future bot accounts) from user-facing UI lists.
 *  Hardcoded to true for now — wire up to a setting later. */
export const showOnlyHumanUsersAtom = atom<boolean>(true);
showOnlyHumanUsersAtom.debugLabel = 'App:showOnlyHumanUsers';

/** The device the page runs on: `mobile` in the phone app (the `/mobile.html` entry), `desktop`
 *  everywhere else — the normal web app counts as `desktop` in a phone browser too. */
export type DeviceKind = "mobile" | "desktop";

/** The device the page runs on (see {@link DeviceKind}). Never persisted: the mobile entry hydrates
 *  it to `mobile` at its first render; layout visibility reads it as the `ctx_device` pseudo field. */
export const deviceAtom = atom<DeviceKind>("desktop");
deviceAtom.debugLabel = 'App:device';

/** The tenant that scopes all content fetches and creates. Persisted, so a returning
 *  user keeps their last context. The Axios interceptor mirrors this value into the
 *  X-Tenant header on every request. */
export const selectedTenantAtom = atom<string | undefined>(initial.selectedTenant);
selectedTenantAtom.debugLabel = 'App:selectedTenant';

// --- localStorage Persistence (write-only atom, call after any state change) ---

const persistAtom = atom(null, (get) => {
    const state: IUiState = {
        uiMode: get(uiModeAtom),
        persona: get(personaAtom),
        menus: get(appMenusAtom),
        ui: {
            menuMode: get(menuUiAtom).menuMode,
            menuWidth: get(menuUiAtom).menuWidth,
            sidebarRightWidth: get(sidebarRightWidthAtom),
            sidebarRailCollapsed: get(sidebarRailCollapsedAtom),
            sidebarRailOpenSection: get(sidebarRailOpenSectionAtom),
            timelineReadingOrder: get(timelineOrderAtom),
            showEmptyFields: get(showEmptyFieldsAtom),
        },
        widgets: get(widgetsAtom),
        selectedTenant: get(selectedTenantAtom),
    };
    localStorage.setItem(localStorageKey, JSON.stringify(state));
});

// --- Action Atoms ---

export const setAppMenuAtom = atom(null, (get, set, menu: IUiStateMenu) => {
    const menus = get(appMenusAtom);
    const index = menus.findIndex(item => item._hid === menu._hid);
    if (index >= 0) {
        set(appMenusAtom, menus.map((m, i) => i === index ? menu : m));
    } else {
        set(appMenusAtom, [...menus, menu]);
    }
    set(persistAtom);
});
setAppMenuAtom.debugLabel = 'App:setMenu';

export const setMenuWidthAtom = atom(null, (_get, set, width: number) => {
    if (width <= 60) {
        set(menuUiAtom, { menuWidth: 60, menuMode: "icon" });
    } else if (width >= 200) {
        set(menuUiAtom, { menuWidth: width, menuMode: "normal" });
    }
    set(persistAtom);
});
setMenuWidthAtom.debugLabel = 'App:setMenuWidth';

export const setSidebarRightWidthAtom = atom(null, (get, set, payload: { key: string; width: number }) => {
    set(sidebarRightWidthAtom, { ...get(sidebarRightWidthAtom), [payload.key]: payload.width });
    set(persistAtom);
});
setSidebarRightWidthAtom.debugLabel = 'App:setSidebarRightWidth';

export const setSidebarRailCollapsedAtom = atom(null, (get, set, payload: { key: string; collapsed: boolean }) => {
    const next = { ...get(sidebarRailCollapsedAtom) };
    if (payload.collapsed) next[payload.key] = true;
    else delete next[payload.key];
    set(sidebarRailCollapsedAtom, next);
    set(persistAtom);
});
setSidebarRailCollapsedAtom.debugLabel = 'App:setSidebarRailCollapsed';

export const setSidebarRailOpenSectionAtom = atom(null, (get, set, payload: { key: string; section: string | null }) => {
    set(sidebarRailOpenSectionAtom, { ...get(sidebarRailOpenSectionAtom), [payload.key]: payload.section });
    set(persistAtom);
});
setSidebarRailOpenSectionAtom.debugLabel = 'App:setSidebarRailOpenSection';

export const setTimelineOrderAtom = atom(null, (_get, set, order: TimelineOrder) => {
    set(timelineOrderAtom, order);
    set(persistAtom);
});
setTimelineOrderAtom.debugLabel = 'App:setTimelineOrder';

export const setShowEmptyFieldsAtom = atom(null, (_get, set, show: boolean) => {
    set(showEmptyFieldsAtom, show);
    set(persistAtom);
});
setShowEmptyFieldsAtom.debugLabel = 'App:setShowEmptyFields';

export const setUiModeAtom = atom(null, (_get, set, mode: IUiState["uiMode"]) => {
    set(uiModeAtom, mode);
    set(persistAtom);
});
setUiModeAtom.debugLabel = 'Ui:setMode';

/** Resets every persisted UI atom to its default — the persisted values were read
 *  from localStorage at module load, so clearing the storage alone would not undo
 *  them within a running session (see `SessionScope`). Keep in sync with the atoms
 *  above when adding persisted state. */
export const resetUiStateAtom = atom(null, (_get, set) => {
    set(uiModeAtom, defaults.uiMode);
    set(personaAtom, defaults.persona);
    set(appMenusAtom, [...defaults.menus]);
    set(menuUiAtom, { menuMode: defaults.ui.menuMode, menuWidth: defaults.ui.menuWidth });
    set(sidebarRightWidthAtom, { ...defaults.ui.sidebarRightWidth });
    set(sidebarRailCollapsedAtom, { ...defaults.ui.sidebarRailCollapsed });
    set(sidebarRailOpenSectionAtom, { ...defaults.ui.sidebarRailOpenSection });
    set(timelineOrderAtom, defaults.ui.timelineReadingOrder);
    set(showEmptyFieldsAtom, defaults.ui.showEmptyFields);
    set(widgetsAtom, { ...defaults.widgets });
    set(selectedTenantAtom, undefined);
});
resetUiStateAtom.debugLabel = 'Ui:reset';

export const setPersonaAtom = atom(null, (_get, set, persona: IUiState["persona"]) => {
    set(personaAtom, persona);
    set(persistAtom);
});
setPersonaAtom.debugLabel = 'App:setPersona';

export const setWidgetAtom = atom(null, (get, set, payload: { key: string; value: unknown }) => {
    set(widgetsAtom, { ...get(widgetsAtom), [payload.key]: payload.value });
    set(persistAtom);
});
setWidgetAtom.debugLabel = 'App:setWidget';

export const setSelectedTenantAtom = atom(null, (_get, set, tenant: string | undefined) => {
    set(selectedTenantAtom, tenant);
    set(persistAtom);
});
setSelectedTenantAtom.debugLabel = 'App:setSelectedTenant';
