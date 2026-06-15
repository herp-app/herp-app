import type IAppState from './IApp';
import type { IAppStateMenu } from './IApp';
import { atom } from 'jotai';
import _ from "lodash";

const localStorageKey = "app";

const stored: Partial<IAppState> = JSON.parse(
    localStorage.getItem(localStorageKey) ?? "{}"
);

const defaults: IAppState = {
    appMode: "user",
    persona: undefined,
    menus: [],
    ui: {
        menuMode: "normal",
        menuWidth: 300,
        sidebarRightWidth: {},
    },
    widgets: {},
};

const initial: IAppState = _.merge({}, defaults, stored);

// --- Individual Atoms ---

export const appModeAtom = atom<IAppState["appMode"]>(initial.appMode);
appModeAtom.debugLabel = 'App:mode';

export const personaAtom = atom<IAppState["persona"]>(initial.persona);
personaAtom.debugLabel = 'App:persona';

/** Whether the global command palette (⌘K) is open. */
export const paletteOpenAtom = atom<boolean>(false);
paletteOpenAtom.debugLabel = 'App:paletteOpen';

/** Collapse state per menu (by _hid) */
export const appMenusAtom = atom<IAppStateMenu[]>(initial.menus);
appMenusAtom.debugLabel = 'App:menus';

export const menuUiAtom = atom<{ menuMode: "normal" | "icon"; menuWidth: number }>({
    menuMode: initial.ui.menuMode,
    menuWidth: initial.ui.menuWidth,
});
menuUiAtom.debugLabel = 'App:menuUi';

export const sidebarRightWidthAtom = atom<{ [key: string]: number }>(initial.ui.sidebarRightWidth);
sidebarRightWidthAtom.debugLabel = 'App:sidebarRightWidth';

export const widgetsAtom = atom<{ [key: string]: unknown }>(initial.widgets);
widgetsAtom.debugLabel = 'App:widgets';

/** Hide non-human users (services, future bot accounts) from user-facing UI lists.
 *  Hardcoded to true for now — wire up to a setting later. */
export const showOnlyHumanUsersAtom = atom<boolean>(true);
showOnlyHumanUsersAtom.debugLabel = 'App:showOnlyHumanUsers';

/** The tenant that scopes all content fetches and creates. Persisted, so a returning
 *  user keeps their last context. The Axios interceptor mirrors this value into the
 *  X-Tenant header on every request. */
export const selectedTenantAtom = atom<string | undefined>(initial.selectedTenant);
selectedTenantAtom.debugLabel = 'App:selectedTenant';

// --- localStorage Persistence (write-only atom, call after any state change) ---

const persistAtom = atom(null, (get) => {
    const state: IAppState = {
        appMode: get(appModeAtom),
        persona: get(personaAtom),
        menus: get(appMenusAtom),
        ui: {
            menuMode: get(menuUiAtom).menuMode,
            menuWidth: get(menuUiAtom).menuWidth,
            sidebarRightWidth: get(sidebarRightWidthAtom),
        },
        widgets: get(widgetsAtom),
        selectedTenant: get(selectedTenantAtom),
    };
    localStorage.setItem(localStorageKey, JSON.stringify(state));
});

// --- Action Atoms ---

export const setAppMenuAtom = atom(null, (get, set, menu: IAppStateMenu) => {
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

export const setAppModeAtom = atom(null, (_get, set, mode: IAppState["appMode"]) => {
    set(appModeAtom, mode);
    set(persistAtom);
});
setAppModeAtom.debugLabel = 'App:setMode';

export const setPersonaAtom = atom(null, (_get, set, persona: IAppState["persona"]) => {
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
