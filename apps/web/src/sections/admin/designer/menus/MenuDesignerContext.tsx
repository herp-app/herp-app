import type { IMenu, IPersona, ISchema } from 'herp-types';
import type { FormError } from '../../../../components/forms/FormAction';
import React, { useCallback, useEffect } from 'react';
import { createContainer } from 'react-tracked';
import { produce } from "immer";
import { untrackDeep } from '../../../../utils/helper';
import { getDescendantIds } from './menuTreeUtils';

// ── State ──────────────────────────────────────────────────────────────────

export interface IMenuDesignerState {
    personas: IPersona[];
    menus: IMenu[];
    selectedPersonaId?: string;
    selectedMenuId?: string;
    deletedPersonaIds: string[];
    deletedMenuIds: string[];
    menuSchema?: ISchema;
    personaSchema?: ISchema;
    menuErrors: Record<string, FormError[]>;
    newMenuIds: string[];
}

// ── History wrapper for undo/redo ──────────────────────────────────────────

interface IHistoryState<S> {
    past: S[];
    present: S;
    future: S[];
}

// ── Actions ────────────────────────────────────────────────────────────────

export type MenuDesignerAction =
    // Persona
    | { type: "PERSONA_ADD"; persona: IPersona }
    | { type: "PERSONA_UPDATE"; id: string; persona: Partial<IPersona> }
    | { type: "PERSONA_DELETE"; id: string }
    | { type: "PERSONA_REORDER"; fromIndex: number; toIndex: number }
    // Menu
    | { type: "MENU_ADD"; menu: IMenu }
    | { type: "MENU_UPDATE"; id: string; menu: Partial<IMenu> }
    | { type: "MENU_DELETE"; id: string }
    | { type: "MENU_MOVE"; menuId: string; newParent: string; newIndex: number }
    | { type: "MENU_SET_ERRORS"; id: string; errors: FormError[] }
    | { type: "MENU_MARK_SEEN"; id: string }
    // UI (no history)
    | { type: "SELECT_PERSONA"; id: string }
    | { type: "SELECT_MENU"; id: string }
    | { type: "DESELECT" }
    // Schemas (no history)
    | { type: "SET_MENU_SCHEMA"; schema: ISchema }
    | { type: "SET_PERSONA_SCHEMA"; schema: ISchema }
    // History
    | { type: "UNDO" }
    | { type: "REDO" };


// Actions that should NOT create a history entry
const NON_HISTORY_ACTIONS = new Set<MenuDesignerAction["type"]>([
    "SELECT_PERSONA",
    "SELECT_MENU",
    "DESELECT",
    "SET_MENU_SCHEMA",
    "SET_PERSONA_SCHEMA",
    "MENU_SET_ERRORS",
    "MENU_MARK_SEEN",
    "UNDO",
    "REDO",
]);

// ── Inner reducer (operates on IMenuDesignerState) ─────────────────────────

export const innerReducer = (state: IMenuDesignerState, action: MenuDesignerAction): IMenuDesignerState => {
    return produce(state, draft => {
        switch (action.type) {
            // ── Persona ────────────────────────────────────────────────
            case "PERSONA_ADD": {
                draft.personas.push(action.persona);
                break;
            }
            case "PERSONA_UPDATE": {
                const idx = draft.personas.findIndex(p => p._hid === action.id);
                if (idx >= 0) {
                    draft.personas[idx] = { ...draft.personas[idx], ...action.persona };

                    // Sync root menu name/label/bundle with persona
                    const primaryMenuId = draft.personas[idx].primaryMenu?.toString();
                    if (primaryMenuId && (action.persona.name || action.persona.label || action.persona.bundle)) {
                        const menuIdx = draft.menus.findIndex(m => m._hid === primaryMenuId);
                        if (menuIdx >= 0) {
                            if (action.persona.name) draft.menus[menuIdx].name = action.persona.name;
                            if (action.persona.label) draft.menus[menuIdx].label = action.persona.label;
                            if (action.persona.bundle) draft.menus[menuIdx].bundle = action.persona.bundle;
                        }
                    }
                }
                break;
            }
            case "PERSONA_DELETE": {
                const idx = draft.personas.findIndex(p => p._hid === action.id);
                if (idx >= 0) {
                    const persona = draft.personas[idx];
                    draft.deletedPersonaIds.push(persona._hid.toString());

                    // Also delete all menus belonging to this persona
                    const menusToDelete = getMenusForPersonaFromDraft(draft.menus as IMenu[], persona as IPersona);
                    for (const menu of menusToDelete) {
                        draft.deletedMenuIds.push(menu._hid.toString());
                    }
                    draft.menus = draft.menus.filter(m => !menusToDelete.some(d => d._hid.toString() === m._hid.toString()));

                    draft.personas.splice(idx, 1);

                    // Clear selection if deleted persona or its menu was selected
                    if (draft.selectedPersonaId === action.id) {
                        delete draft.selectedPersonaId;
                        delete draft.selectedMenuId;
                    }
                }
                break;
            }
            case "PERSONA_REORDER": {
                const { fromIndex, toIndex } = action;
                if (fromIndex >= 0 && fromIndex < draft.personas.length &&
                    toIndex >= 0 && toIndex < draft.personas.length) {
                    const [moved] = draft.personas.splice(fromIndex, 1);
                    draft.personas.splice(toIndex, 0, moved);
                    // Update weights based on new order
                    draft.personas.forEach((p, i) => { p.weight = i; });
                }
                break;
            }

            // ── Menu ───────────────────────────────────────────────────
            case "MENU_ADD": {
                draft.menus.push(action.menu);
                draft.newMenuIds.push(action.menu._hid.toString());
                break;
            }
            case "MENU_UPDATE": {
                const idx = draft.menus.findIndex(m => m._hid === action.id);
                if (idx >= 0) {
                    draft.menus[idx] = { ...draft.menus[idx], ...action.menu };
                }
                break;
            }
            case "MENU_DELETE": {
                const idx = draft.menus.findIndex(m => m._hid === action.id);
                if (idx >= 0) {
                    // Delete the menu and all its descendants
                    const descendantIds = getDescendantIds(draft.menus, action.id);
                    const idsToDelete = [action.id, ...descendantIds];
                    for (const id of idsToDelete) {
                        draft.deletedMenuIds.push(id);
                        delete draft.menuErrors[id];
                    }
                    draft.menus = draft.menus.filter(m => !idsToDelete.includes(m._hid));

                    // Clear selection if deleted menu was selected
                    if (draft.selectedMenuId && idsToDelete.includes(draft.selectedMenuId)) {
                        delete draft.selectedMenuId;
                    }
                }
                break;
            }
            case "MENU_SET_ERRORS": {
                if (action.errors.length > 0) {
                    draft.menuErrors[action.id] = action.errors;
                } else {
                    delete draft.menuErrors[action.id];
                }
                break;
            }
            case "MENU_MARK_SEEN": {
                draft.newMenuIds = draft.newMenuIds.filter(id => id !== action.id);
                break;
            }
            case "MENU_MOVE": {
                const menuIdx = draft.menus.findIndex(m => m._hid === action.menuId);
                if (menuIdx >= 0) {
                    // Update parent
                    draft.menus[menuIdx].parent = action.newParent;

                    // Update weight to position among siblings
                    const siblings = draft.menus
                        .filter(m => m.parent === action.newParent && m._hid !== action.menuId)
                        .sort((a, b) => (a.weight ?? 0) - (b.weight ?? 0));

                    siblings.splice(action.newIndex, 0, draft.menus[menuIdx]);
                    siblings.forEach((s, i) => { s.weight = i; });
                }
                break;
            }

            // ── UI ─────────────────────────────────────────────────────
            case "SELECT_PERSONA": {
                draft.selectedPersonaId = action.id;
                delete draft.selectedMenuId;
                break;
            }
            case "SELECT_MENU": {
                draft.selectedMenuId = action.id;
                break;
            }
            case "DESELECT": {
                delete draft.selectedPersonaId;
                delete draft.selectedMenuId;
                break;
            }

            // ── Schemas ────────────────────────────────────────────────
            case "SET_MENU_SCHEMA": {
                draft.menuSchema = action.schema;
                break;
            }
            case "SET_PERSONA_SCHEMA": {
                draft.personaSchema = action.schema;
                break;
            }
        }
    });
};

// Helper to collect menus for a persona (used inside immer draft)
function getMenusForPersonaFromDraft(menus: IMenu[], persona: IPersona): IMenu[] {
    const result: IMenu[] = [];
    const collect = (parentId: string) => {
        for (const menu of menus) {
            if (menu.parent === parentId) {
                result.push(menu);
                collect(menu._hid);
            }
        }
    };
    collect(persona.primaryMenu);
    return result;
}


// ── History reducer (wraps innerReducer) ───────────────────────────────────

const MAX_HISTORY = 50;

const historyReducer = (
    historyState: IHistoryState<IMenuDesignerState>,
    action: MenuDesignerAction
): IHistoryState<IMenuDesignerState> => {
    switch (action.type) {
        case "UNDO": {
            if (historyState.past.length === 0) return historyState;
            const previous = historyState.past[historyState.past.length - 1];
            return {
                past: historyState.past.slice(0, -1),
                present: {
                    ...previous,
                    // Preserve UI selection state from current
                    selectedPersonaId: historyState.present.selectedPersonaId,
                    selectedMenuId: historyState.present.selectedMenuId,
                    menuSchema: historyState.present.menuSchema,
                    personaSchema: historyState.present.personaSchema,
                    menuErrors: historyState.present.menuErrors,
                },
                future: [historyState.present, ...historyState.future],
            };
        }
        case "REDO": {
            if (historyState.future.length === 0) return historyState;
            const next = historyState.future[0];
            return {
                past: [...historyState.past, historyState.present],
                present: {
                    ...next,
                    // Preserve UI selection state from current
                    selectedPersonaId: historyState.present.selectedPersonaId,
                    selectedMenuId: historyState.present.selectedMenuId,
                    menuSchema: historyState.present.menuSchema,
                    personaSchema: historyState.present.personaSchema,
                    menuErrors: historyState.present.menuErrors,
                },
                future: historyState.future.slice(1),
            };
        }
        default: {
            const newPresent = innerReducer(historyState.present, action);

            // If nothing changed, return same reference
            if (newPresent === historyState.present) return historyState;

            // Non-history actions don't push to past
            if (NON_HISTORY_ACTIONS.has(action.type)) {
                return { ...historyState, present: newPresent };
            }

            // Push to history
            const newPast = [...historyState.past, historyState.present].slice(-MAX_HISTORY);
            return {
                past: newPast,
                present: newPresent,
                future: [], // Clear redo stack on new action
            };
        }
    }
};


// ── Container ──────────────────────────────────────────────────────────────

// The outer state exposed to components includes the present state + history metadata
export interface IMenuDesignerContextState extends IMenuDesignerState {
    canUndo: boolean;
    canRedo: boolean;
}

const {
    Provider: MenuDesignerProvider,
    useTrackedState: useMenuDesignerTrackedState,
    useUpdate: useDispatch,
} = createContainer<IMenuDesignerContextState, (action: MenuDesignerAction) => any, {
    personas: IPersona[];
    menus: IMenu[];
    menuSchema?: ISchema;
    personaSchema?: ISchema;
}>((props) => {
    const initialInner: IMenuDesignerState = {
        personas: props.personas,
        menus: props.menus,
        deletedPersonaIds: [],
        deletedMenuIds: [],
        menuSchema: props.menuSchema,
        personaSchema: props.personaSchema,
        menuErrors: {},
        newMenuIds: [],
    };

    const initialHistory: IHistoryState<IMenuDesignerState> = {
        past: [],
        present: initialInner,
        future: [],
    };

    const [historyState, historyDispatch] = React.useReducer(historyReducer, initialHistory);

    // Expose a flat state with undo/redo metadata
    const exposedState: IMenuDesignerContextState = {
        ...historyState.present,
        canUndo: historyState.past.length > 0,
        canRedo: historyState.future.length > 0,
    };

    return [exposedState, historyDispatch];
});


const useMenuDesignerState = () => {
    return useMenuDesignerTrackedState();
};

const useMenuDesignerDispatch = () => {
    const dispatch = useDispatch();
    return useCallback((action: MenuDesignerAction) => {
        const untrackedAction = untrackDeep(action);
        dispatch(untrackedAction);
    }, [dispatch]);
};

// Keyboard shortcuts hook
export const useMenuDesignerKeyboardShortcuts = () => {
    const dispatch = useMenuDesignerDispatch();

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const isMod = e.metaKey || e.ctrlKey;
            if (isMod && e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                dispatch({ type: "UNDO" });
            }
            if (isMod && e.key === 'z' && e.shiftKey) {
                e.preventDefault();
                dispatch({ type: "REDO" });
            }
        };

        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [dispatch]);
};


export {
    MenuDesignerProvider,
    useMenuDesignerState,
    useMenuDesignerDispatch,
    innerReducer as menuDesignerReducer,
    historyReducer as menuDesignerHistoryReducer,
};
