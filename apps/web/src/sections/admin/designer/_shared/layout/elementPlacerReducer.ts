import type { ILayoutRegion } from 'herp-types';
import { produce } from 'immer';
import {
    innerReducer as layoutInnerReducer,
    type ILayoutDesignerState,
    type LayoutDesignerAction,
    type ElementPath,
    type IHistoryState,
    MAX_HISTORY,
} from '../../layouts/LayoutDesignerContext';

/**
 * @file Reducer of the element placer: the layout tree (delegated to the layout designer's
 * reducer), the placed elements and their slot assignments, and the slot walkers that keep
 * placements in their slots when the layout changes (renames, removals) — every region-bearing
 * element (region, tabs, collapse, fieldset, wrapper, fixToTop, pageArea) is walked.
 */

// ── Generic Element Interface ────────────────────────────────────────

export interface IPlacedElement {
    /** Unique identifier for this element within the placer */
    id: string;
}

// ── State ────────────────────────────────────────────────────────────

export interface IElementPlacerState<T extends IPlacedElement = IPlacedElement> {
    // Layout tree (delegated to LayoutDesigner)
    root: ILayoutRegion;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };

    // Element placement
    elements: T[];
    slotAssignments: Record<string, string[]>; // slotId → ordered element ids

    // Template mode
    templateLayoutHid?: string;
    templateLayoutLabel?: string;

    // Layout schema (for element settings panel)
    layoutSchema?: import('herp-types').ISchema;

    // UI (non-history)
    selectedPath?: ElementPath;
    editElementId?: string;
    advancedMode?: boolean;
    pageAreaPreview?: boolean;
}

// ── Actions ──────────────────────────────────────────────────────────

export type ElementPlacerAction<T extends IPlacedElement = IPlacedElement> =
    // Layout actions (delegated to layoutInnerReducer)
    | LayoutDesignerAction
    // Placed element operations (prefixed to avoid collision with layout ELEMENT_* actions)
    | { type: 'PLACED_SET'; element: T }
    | { type: 'PLACED_UPDATE'; id: string; data: Partial<T> }
    | { type: 'PLACED_DELETE'; id: string }
    // Slot operations
    | { type: 'SLOT_ASSIGN'; slotId: string; elementId: string; index?: number }
    | { type: 'SLOT_UNASSIGN'; slotId: string; elementId: string }
    | { type: 'SLOT_REORDER'; slotId: string; elementId: string; toIndex: number }
    | { type: 'SLOT_MOVE'; elementId: string; fromSlotId: string; toSlotId: string; toIndex?: number }
    // Template
    | { type: 'SET_LAYOUT_TEMPLATE'; templateLayoutHid: string; root: ILayoutRegion; label?: string }
    | { type: 'CLEAR_LAYOUT_TEMPLATE' }
    // UI (non-history)
    | { type: 'EDIT_ELEMENT'; id: string }
    | { type: 'CLOSE_EDIT_ELEMENT' };

// Actions that don't push to undo history
const NON_HISTORY_ACTIONS = new Set<string>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'TOGGLE_PAGE_AREA_PREVIEW', 'UNDO', 'REDO',
    'EDIT_ELEMENT', 'CLOSE_EDIT_ELEMENT',
]);

// Layout action types that should be delegated to layoutInnerReducer
const LAYOUT_ACTION_TYPES = new Set([
    'ELEMENT_ADD', 'ELEMENT_REMOVE', 'ELEMENT_MOVE', 'ELEMENT_UPDATE',
    'REGION_UPDATE', 'ROOT_UPDATE', 'META_UPDATE',
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'TOGGLE_PAGE_AREA_PREVIEW',
]);

// ── Layout slot extraction ───────────────────────────────────────────

/** Recursively collect all slot IDs from a layout region tree */
export function collectSlotIds(region: ILayoutRegion): string[] {
    const ids: string[] = [];
    for (const el of region.elements ?? []) {
        if ('slot' in el) {
            ids.push((el as any).slot.id);
        } else if ('region' in el) {
            ids.push(...collectSlotIds((el as any).region));
        } else if ('tabs' in el) {
            for (const tab of (el as any).tabs.props.tabs) {
                ids.push(...collectSlotIds(tab.region));
            }
        } else if ('collapse' in el) {
            ids.push(...collectSlotIds((el as any).collapse.props.region));
        } else if ('fieldset' in el) {
            ids.push(...collectSlotIds((el as any).fieldset.props.region));
        } else if ('wrapper' in el) {
            ids.push(...collectSlotIds((el as any).wrapper.props.region));
        } else if ('fixToTop' in el) {
            ids.push(...collectSlotIds((el as any).fixToTop.props.region));
        } else if ('pageArea' in el) {
            ids.push(...collectSlotIds(el.pageArea.props.region));
        }
    }
    return ids;
}

/**
 * Recursively collect slot IDs keyed by their structural path. Used to detect
 * slot renames vs. genuine deletions: a slot at the same path in old and new
 * root with a different `id` is a rename (not an add+remove).
 */
export function collectSlotIdsByPath(region: ILayoutRegion, prefix = 'root'): Map<string, string> {
    const result = new Map<string, string>();
    (region.elements ?? []).forEach((el, i) => {
        const elPath = `${prefix}.elements[${i}]`;
        if ('slot' in el) {
            result.set(`${elPath}.slot`, (el as any).slot.id);
        } else if ('region' in el) {
            for (const [k, v] of collectSlotIdsByPath((el as any).region, `${elPath}.region`)) {
                result.set(k, v);
            }
        } else if ('tabs' in el) {
            (el as any).tabs.props.tabs.forEach((tab: any, ti: number) => {
                for (const [k, v] of collectSlotIdsByPath(tab.region, `${elPath}.tabs.props.tabs[${ti}].region`)) {
                    result.set(k, v);
                }
            });
        } else if ('collapse' in el) {
            for (const [k, v] of collectSlotIdsByPath((el as any).collapse.props.region, `${elPath}.collapse.props.region`)) {
                result.set(k, v);
            }
        } else if ('fieldset' in el) {
            for (const [k, v] of collectSlotIdsByPath((el as any).fieldset.props.region, `${elPath}.fieldset.props.region`)) {
                result.set(k, v);
            }
        } else if ('wrapper' in el) {
            for (const [k, v] of collectSlotIdsByPath((el as any).wrapper.props.region, `${elPath}.wrapper.props.region`)) {
                result.set(k, v);
            }
        } else if ('fixToTop' in el) {
            for (const [k, v] of collectSlotIdsByPath((el as any).fixToTop.props.region, `${elPath}.fixToTop.props.region`)) {
                result.set(k, v);
            }
        } else if ('pageArea' in el) {
            for (const [k, v] of collectSlotIdsByPath(el.pageArea.props.region, `${elPath}.pageArea.props.region`)) {
                result.set(k, v);
            }
        }
    });
    return result;
}

/**
 * Compute slot renames by diffing path-keyed slot ID maps from prev → next.
 * For each path present in BOTH trees with a different ID, emit a rename
 * `oldId → newId`. Returns an empty record if nothing changed.
 *
 * Heuristic: stable for plain slot renames. Inserting/removing a slot shifts
 * the paths of all following slots, which puts an EXISTING id at a compared
 * path — that is a move, not a rename, so a pair only counts when the old id
 * vanished from the tree AND the new id did not exist before. Concurrent
 * rename + reorder of the same slot is detected as remove+add (the path
 * itself shifts) and falls back to the "last slot" handling — acceptable for
 * the rare combined-edit case.
 */
export function computeSlotRenames(
    prev: ILayoutRegion,
    next: ILayoutRegion,
): Record<string, string> {
    const prevByPath = collectSlotIdsByPath(prev);
    const nextByPath = collectSlotIdsByPath(next);
    const prevIds = new Set(prevByPath.values());
    const nextIds = new Set(nextByPath.values());
    const renames: Record<string, string> = {};
    for (const [path, prevId] of prevByPath) {
        const nextId = nextByPath.get(path);
        if (nextId === undefined || nextId === prevId) continue;
        if (nextIds.has(prevId) || prevIds.has(nextId)) continue;
        renames[prevId] = nextId;
    }
    return renames;
}

/**
 * Re-map slot assignments when layout changes. With an explicit `renames` map
 * (typically produced by `computeSlotRenames`), renamed slot IDs are
 * migrated to their new ID. Slots truly removed from the layout fall back to
 * the last remaining slot.
 */
export function remapSlotAssignments(
    oldAssignments: Record<string, string[]>,
    newRoot: ILayoutRegion,
    renames: Record<string, string> = {},
): Record<string, string[]> {
    const newSlotIds = collectSlotIds(newRoot);
    if (newSlotIds.length === 0) return {};

    const lastSlotId = newSlotIds[newSlotIds.length - 1];
    const result: Record<string, string[]> = {};

    for (const [oldSlotId, elementIds] of Object.entries(oldAssignments)) {
        const targetId = renames[oldSlotId] ?? oldSlotId;
        if (newSlotIds.includes(targetId)) {
            result[targetId] = [...(result[targetId] ?? []), ...elementIds];
        } else {
            result[lastSlotId] = [...(result[lastSlotId] ?? []), ...elementIds];
        }
    }

    return result;
}

// ── Inner Reducer ────────────────────────────────────────────────────

export const elementPlacerInnerReducer = <T extends IPlacedElement>(
    state: IElementPlacerState<T>,
    action: ElementPlacerAction<T>,
): IElementPlacerState<T> => {
    // Template mode: block layout-mutating actions (only allow DESELECT/SET_SCHEMA and the
    // view-only page-area preview toggle)
    const LAYOUT_READ_ONLY_ALLOWED = new Set(['DESELECT', 'SET_SCHEMA', 'TOGGLE_PAGE_AREA_PREVIEW']);
    if (LAYOUT_ACTION_TYPES.has(action.type) && state.templateLayoutHid && !LAYOUT_READ_ONLY_ALLOWED.has(action.type)) {
        return state;
    }

    // Layout actions: delegate to layoutInnerReducer
    if (LAYOUT_ACTION_TYPES.has(action.type)) {
        const layoutAction = action as LayoutDesignerAction;
        const layoutState: ILayoutDesignerState = {
            root: state.root,
            name: state.layoutMeta.name,
            label: state.layoutMeta.label,
            bundle: state.layoutMeta.bundle,
            template: state.layoutMeta.template,
            _hid: state.layoutMeta._hid,
            layoutSchema: state.layoutSchema,
            selectedPath: state.selectedPath,
            advancedMode: state.advancedMode,
            pageAreaPreview: state.pageAreaPreview,
        };

        const newLayoutState = layoutInnerReducer(layoutState, layoutAction);
        if (newLayoutState === layoutState) return state;

        return {
            ...state,
            root: newLayoutState.root,
            layoutMeta: {
                name: newLayoutState.name,
                label: newLayoutState.label,
                bundle: newLayoutState.bundle,
                template: newLayoutState.template,
                _hid: newLayoutState._hid,
            },
            layoutSchema: newLayoutState.layoutSchema,
            selectedPath: newLayoutState.selectedPath,
            advancedMode: newLayoutState.advancedMode,
            pageAreaPreview: newLayoutState.pageAreaPreview,
            // SELECT clears editElementId for mutual exclusivity
            ...(action.type === 'SELECT' ? { editElementId: undefined } : {}),
        };
    }

    return produce(state, (draft) => {
        switch (action.type) {
            // ── Placed element operations ─────────────────────────────
            case 'PLACED_SET': {
                const idx = draft.elements.findIndex((e: IPlacedElement) => e.id === action.element.id);
                if (idx >= 0) {
                    (draft.elements as IPlacedElement[])[idx] = action.element;
                } else {
                    (draft.elements as IPlacedElement[]).push(action.element);
                }
                break;
            }
            case 'PLACED_UPDATE': {
                const elem = draft.elements.find((e: IPlacedElement) => e.id === action.id);
                if (elem) {
                    Object.assign(elem, action.data, { id: elem.id }); // preserve id
                }
                break;
            }
            case 'PLACED_DELETE': {
                // Remove from all slot assignments
                for (const elementIds of Object.values(draft.slotAssignments)) {
                    const idx = elementIds.indexOf(action.id);
                    if (idx >= 0) elementIds.splice(idx, 1);
                }
                // Remove element
                draft.elements = draft.elements.filter((e: IPlacedElement) => e.id !== action.id) as any;
                // Close edit sidebar if this element was being edited
                if (draft.editElementId === action.id) {
                    delete draft.editElementId;
                }
                break;
            }

            // ── Slot operations ──────────────────────────────────────
            case 'SLOT_ASSIGN': {
                // Remove from any existing slot first (element can only be in one slot)
                for (const elementIds of Object.values(draft.slotAssignments)) {
                    const idx = elementIds.indexOf(action.elementId);
                    if (idx >= 0) elementIds.splice(idx, 1);
                }
                if (!draft.slotAssignments[action.slotId]) {
                    draft.slotAssignments[action.slotId] = [];
                }
                const arr = draft.slotAssignments[action.slotId];
                const insertIdx = action.index ?? arr.length;
                arr.splice(insertIdx, 0, action.elementId);
                break;
            }
            case 'SLOT_UNASSIGN': {
                const arr = draft.slotAssignments[action.slotId];
                if (arr) {
                    const idx = arr.indexOf(action.elementId);
                    if (idx >= 0) arr.splice(idx, 1);
                }
                break;
            }
            case 'SLOT_REORDER': {
                const arr = draft.slotAssignments[action.slotId];
                if (arr) {
                    const fromIdx = arr.indexOf(action.elementId);
                    if (fromIdx >= 0) {
                        arr.splice(fromIdx, 1);
                        const toIdx = Math.min(action.toIndex, arr.length);
                        arr.splice(toIdx, 0, action.elementId);
                    }
                }
                break;
            }
            case 'SLOT_MOVE': {
                // Remove from source slot
                const fromArr = draft.slotAssignments[action.fromSlotId];
                if (fromArr) {
                    const idx = fromArr.indexOf(action.elementId);
                    if (idx >= 0) fromArr.splice(idx, 1);
                }
                // Add to target slot
                if (!draft.slotAssignments[action.toSlotId]) {
                    draft.slotAssignments[action.toSlotId] = [];
                }
                const toArr = draft.slotAssignments[action.toSlotId];
                const insertIdx = action.toIndex ?? toArr.length;
                toArr.splice(insertIdx, 0, action.elementId);
                break;
            }

            // ── Template ─────────────────────────────────────────────
            case 'SET_LAYOUT_TEMPLATE': {
                draft.templateLayoutHid = action.templateLayoutHid;
                draft.templateLayoutLabel = action.label;
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, action.root);
                draft.root = action.root;
                delete draft.selectedPath;
                delete draft.editElementId;
                break;
            }
            case 'CLEAR_LAYOUT_TEMPLATE': {
                delete draft.templateLayoutHid;
                delete draft.templateLayoutLabel;
                delete draft.layoutMeta._hid;
                const emptyRoot: ILayoutRegion = { id: 'root', layout: 'stack', elements: [] };
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, emptyRoot);
                draft.root = emptyRoot;
                delete draft.selectedPath;
                delete draft.editElementId;
                break;
            }

            // ── UI ───────────────────────────────────────────────────
            case 'EDIT_ELEMENT': {
                draft.editElementId = action.id;
                delete draft.selectedPath;
                break;
            }
            case 'CLOSE_EDIT_ELEMENT': {
                delete draft.editElementId;
                break;
            }
        }
    });
};

// ── History Reducer ──────────────────────────────────────────────────

export const elementPlacerHistoryReducer = <T extends IPlacedElement>(
    historyState: IHistoryState<IElementPlacerState<T>>,
    action: ElementPlacerAction<T>,
): IHistoryState<IElementPlacerState<T>> => {
    switch (action.type) {
        case 'UNDO': {
            if (historyState.past.length === 0) return historyState;
            const previous = historyState.past[historyState.past.length - 1];
            return {
                past: historyState.past.slice(0, -1),
                present: {
                    ...previous,
                    // Preserve UI state across undo/redo
                    selectedPath: historyState.present.selectedPath,
                    editElementId: historyState.present.editElementId,
                    layoutSchema: historyState.present.layoutSchema,
                    advancedMode: historyState.present.advancedMode,
                    pageAreaPreview: historyState.present.pageAreaPreview,
                },
                future: [historyState.present, ...historyState.future],
            };
        }
        case 'REDO': {
            if (historyState.future.length === 0) return historyState;
            const next = historyState.future[0];
            return {
                past: [...historyState.past, historyState.present],
                present: {
                    ...next,
                    selectedPath: historyState.present.selectedPath,
                    editElementId: historyState.present.editElementId,
                    layoutSchema: historyState.present.layoutSchema,
                    advancedMode: historyState.present.advancedMode,
                    pageAreaPreview: historyState.present.pageAreaPreview,
                },
                future: historyState.future.slice(1),
            };
        }
        default: {
            const newPresent = elementPlacerInnerReducer(historyState.present, action);
            if (newPresent === historyState.present) return historyState;

            if (NON_HISTORY_ACTIONS.has(action.type)) {
                return { ...historyState, present: newPresent };
            }

            const newPast = [...historyState.past, historyState.present].slice(-MAX_HISTORY);
            return { past: newPast, present: newPresent, future: [] };
        }
    }
};
