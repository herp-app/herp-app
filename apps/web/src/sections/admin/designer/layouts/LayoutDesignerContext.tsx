import type { ILayoutRegion, ILayoutElement, ILayoutPageAreaData, ILayoutSidebarRail, ISchema, LayoutGridSpan, PageAreaKind } from 'herp-types';
import { canPlacePageArea } from 'herp-types/utils';
import React, { useContext, useEffect, useMemo } from 'react';
import { produce } from 'immer';
import _ from 'lodash';
import { buildHistoryReducer, type IHistoryState as IHistoryStateShared } from '../../../../utils/jotai';
import { createScopedReducerStore } from '../_shared/history/createScopedReducerStore';
import { useHistory } from '../_shared/history/HistoryProvider';

/**
 * @file State of the layout designer: the layout tree and the layout's sidebar rail, its reducer
 * (element add / move / update, with the page-area guard — a `pageArea` only directly in the root,
 * each area once — and the sidebar rail update), the
 * session-only UI flags (selection, advanced mode, page-area preview), the history bridge, and the
 * tree helpers every designer walker shares (ids, default elements, type labels).
 */

// ── Types ─────────────────────────────────────────────────────────────

export type LayoutElementType = 'slot' | 'heading' | 'region' | 'tabs' | 'collapse' | 'fieldset' | 'wrapper' | 'fixToTop' | 'pageArea';

/** Path to navigate the layout tree. e.g. ["root", "elements", 0, "region", "elements", 1] */
export type ElementPath = (string | number)[];

export interface ILayoutDesignerState {
    root: ILayoutRegion;
    /** The layout's sidebar rail (enabled, sections as slots); unset = the layout has none yet. */
    sidebarRail?: ILayoutSidebarRail;
    name: string;
    label: string;
    bundle: string;
    template?: boolean;
    _hid?: string;
    selectedPath?: ElementPath;
    layoutSchema?: ISchema;
    advancedMode?: boolean;
    /** Canvas view of the page areas (session only, never saved): `false` = inline where they
     *  sit in the tree (view A, for editing), `true` = at their page position (view B). */
    pageAreaPreview?: boolean;
}

// ── Actions ───────────────────────────────────────────────────────────

export type LayoutDesignerAction =
    // Element operations (push to history)
    | { type: 'ELEMENT_ADD'; parentPath: ElementPath; element: ILayoutElement; index?: number }
    | { type: 'ELEMENT_REMOVE'; path: ElementPath }
    | { type: 'ELEMENT_MOVE'; fromPath: ElementPath; toParentPath: ElementPath; toIndex: number }
    | { type: 'ELEMENT_UPDATE'; path: ElementPath; element: ILayoutElement }
    // Region operations
    | { type: 'REGION_UPDATE'; path: ElementPath; region: Partial<ILayoutRegion> }
    // Root operations
    | { type: 'ROOT_UPDATE'; root: Partial<ILayoutRegion> }
    | { type: 'SIDEBAR_RAIL_UPDATE'; sidebarRail: ILayoutSidebarRail }
    | { type: 'META_UPDATE'; name?: string; label?: string; bundle?: string; template?: boolean }
    // UI (no history)
    | { type: 'SELECT'; path: ElementPath }
    | { type: 'DESELECT' }
    | { type: 'SET_SCHEMA'; schema: ISchema }
    | { type: 'TOGGLE_ADVANCED' }
    | { type: 'TOGGLE_PAGE_AREA_PREVIEW' }
    // History
    | { type: 'UNDO' }
    | { type: 'REDO' };

export const NON_HISTORY_ACTIONS = new Set<LayoutDesignerAction['type']>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'TOGGLE_PAGE_AREA_PREVIEW', 'UNDO', 'REDO',
]);

// Fields preserved from current state when undoing/redoing
const PRESERVE_ON_UNDO_REDO: (keyof ILayoutDesignerState)[] = [
    'selectedPath',
    'layoutSchema',
    'pageAreaPreview',
];

// Coalescing: repeated UPDATE actions on the same target merge into the last history entry,
// so text-field edits + rapid slider tweaks don't flood the undo stack.
const getCoalesceKey = (action: LayoutDesignerAction): string | null => {
    switch (action.type) {
        case 'ELEMENT_UPDATE': return `ELEMENT_UPDATE:${action.path.join('.')}`;
        case 'REGION_UPDATE': return `REGION_UPDATE:${action.path.join('.')}`;
        case 'ROOT_UPDATE': return 'ROOT_UPDATE';
        case 'SIDEBAR_RAIL_UPDATE': return 'SIDEBAR_RAIL_UPDATE';
        case 'META_UPDATE': return 'META_UPDATE';
        default: return null;
    }
};

// ── Tree Helpers (exported for consumer composition) ─────────────────

/** Get nested value from root using a path */
export function getByPath(root: any, path: ElementPath): any {
    return _.get(root, path);
}

/** Set nested value using immer draft */
export function setByPath(draft: any, path: ElementPath, value: any) {
    _.set(draft, path, value);
}

/** Get the elements array path from an element path (strip last index) */
export function parentElementsPath(elementPath: ElementPath): ElementPath {
    // e.g. ["root", "elements", 2] → ["root", "elements"]
    return elementPath.slice(0, -1);
}

/** Get the element index from path */
export function elementIndex(elementPath: ElementPath): number {
    return elementPath[elementPath.length - 1] as number;
}

/** Redistribute grid columns evenly for a given element count, totaling 12 */
export function redistributeColumns(count: number): Array<{ span: LayoutGridSpan }> {
    if (count <= 0) return [];
    const base = Math.floor(12 / count) as LayoutGridSpan;
    const remainder = 12 - base * count;
    return Array.from({ length: count }, (_, i) => ({
        span: (i < remainder ? base + 1 : base) as LayoutGridSpan,
    }));
}

/** The path the designers select the layout's sidebar rail with (its settings, not a tree element). */
export const SIDEBAR_RAIL_PATH: ElementPath = ['sidebarRail'];

/** Whether a path selects the layout's sidebar rail. */
export function isSidebarRailPath(path: ElementPath | undefined): boolean {
    return !!path && path.length === 1 && path[0] === 'sidebarRail';
}

/** Whether a region path points at the layout root (`['root']`). */
export function isRootRegionPath(path: ElementPath | undefined): boolean {
    return !!path && path.length === 1 && path[0] === 'root';
}

/** Whether a layout element is a page area. */
export function isPageAreaElement(element: ILayoutElement | undefined | null): element is { pageArea: ILayoutPageAreaData } {
    return !!element && typeof element === 'object' && 'pageArea' in element && !!element.pageArea;
}

/** The page-area kinds placed directly in the root (where page areas belong). */
export function rootPageAreaKinds(root: ILayoutRegion | undefined): Set<PageAreaKind> {
    const kinds = new Set<PageAreaKind>();
    for (const element of root?.elements ?? []) {
        if (isPageAreaElement(element)) kinds.add(element.pageArea.props.area);
    }
    return kinds;
}

/**
 * The designer's drop guard (single source for add and move): a page area may only land directly
 * in the root, and only when no other page area of its kind exists (`fromPath` = the element is
 * moved, so it does not block itself). Every other element may go anywhere.
 */
export function canPlaceElement(
    root: ILayoutRegion,
    element: ILayoutElement | undefined,
    toParentPath: ElementPath,
    fromPath?: ElementPath,
): boolean {
    if (!isPageAreaElement(element)) return true;
    const { id, props } = element.pageArea;
    return canPlacePageArea(root, props.area, isRootRegionPath(toParentPath), fromPath ? id : undefined);
}

/** If the region at `path` is a grid, adjust its columns to match its element count. Root page
 *  areas do not count: on a page they sit at their page position, not in a root column. */
export function adjustGridColumns(draft: object, regionPath: ElementPath) {
    const region = getByPath(draft, regionPath) as ILayoutRegion | undefined;
    if (!region || region.layout !== 'grid' || !region.columns) return;
    const count = isRootRegionPath(regionPath)
        ? region.elements.filter((element) => !isPageAreaElement(element)).length
        : region.elements.length;
    if (count !== region.columns.length) {
        region.columns = redistributeColumns(count);
    }
}

// ── Inner Reducer ─────────────────────────────────────────────────────

export const innerReducer = (state: ILayoutDesignerState, action: LayoutDesignerAction): ILayoutDesignerState => {
    return produce(state, draft => {
        switch (action.type) {
            case 'ELEMENT_ADD': {
                if (!canPlaceElement(state.root, action.element, action.parentPath)) break;
                const elements = getByPath(draft, [...action.parentPath, 'elements']) as ILayoutElement[];
                if (elements) {
                    const idx = action.index ?? elements.length;
                    elements.splice(idx, 0, action.element);
                    adjustGridColumns(draft, action.parentPath);
                }
                break;
            }
            case 'ELEMENT_REMOVE': {
                // Only elements of the tree can be removed (the sidebar rail is switched off instead).
                if (action.path[0] !== 'root') break;
                const arrPath = parentElementsPath(action.path);
                const idx = elementIndex(action.path);
                const elements = getByPath(draft, arrPath) as ILayoutElement[];
                if (elements && idx >= 0 && idx < elements.length) {
                    elements.splice(idx, 1);
                    // arrPath is e.g. ["root", "elements"] → region is ["root"]
                    const regionPath = arrPath.slice(0, -1);
                    adjustGridColumns(draft, regionPath);
                }
                // Clear selection if removed element was selected
                if (draft.selectedPath && _.isEqual(draft.selectedPath, action.path)) {
                    delete draft.selectedPath;
                }
                break;
            }
            case 'ELEMENT_MOVE': {
                const movedElement = getByPath(state, action.fromPath) as ILayoutElement | undefined;
                if (!canPlaceElement(state.root, movedElement, action.toParentPath, action.fromPath)) break;
                const fromArr = getByPath(draft, parentElementsPath(action.fromPath)) as ILayoutElement[];
                const fromIdx = elementIndex(action.fromPath);
                if (!fromArr || fromIdx < 0) break;

                const toArr = getByPath(draft, [...action.toParentPath, 'elements']) as ILayoutElement[];
                if (!toArr) break;

                // Adjust target index when moving within the same array
                let toIdx = action.toIndex;
                if (fromArr === toArr) {
                    if (fromIdx < toIdx) toIdx--;
                    // No-op if position unchanged
                    if (fromIdx === toIdx) break;
                }

                const [moved] = fromArr.splice(fromIdx, 1);
                toArr.splice(toIdx, 0, moved);

                // Adjust grid columns for source and target regions
                const fromRegionPath = parentElementsPath(action.fromPath).slice(0, -1);
                adjustGridColumns(draft, fromRegionPath);
                adjustGridColumns(draft, action.toParentPath);
                break;
            }
            case 'ELEMENT_UPDATE': {
                setByPath(draft, action.path, action.element);
                break;
            }
            case 'REGION_UPDATE': {
                const region = getByPath(draft, action.path);
                if (region) {
                    Object.assign(region, action.region);
                }
                break;
            }
            case 'ROOT_UPDATE': {
                Object.assign(draft.root, action.root);
                break;
            }
            case 'SIDEBAR_RAIL_UPDATE': {
                draft.sidebarRail = action.sidebarRail;
                break;
            }
            case 'META_UPDATE': {
                if (action.name !== undefined) draft.name = action.name;
                if (action.label !== undefined) draft.label = action.label;
                if (action.bundle !== undefined) draft.bundle = action.bundle;
                if (action.template !== undefined) draft.template = action.template;
                break;
            }
            case 'SELECT': {
                draft.selectedPath = action.path;
                break;
            }
            case 'DESELECT': {
                delete draft.selectedPath;
                break;
            }
            case 'SET_SCHEMA': {
                draft.layoutSchema = action.schema;
                break;
            }
            case 'TOGGLE_ADVANCED': {
                draft.advancedMode = !draft.advancedMode;
                break;
            }
            case 'TOGGLE_PAGE_AREA_PREVIEW': {
                draft.pageAreaPreview = !draft.pageAreaPreview;
                break;
            }
        }
    });
};

// ── History ───────────────────────────────────────────────────────────
// Re-export IHistoryState shape for consumers that still import it here
// (ElementPlacer / FormDesigner — migrated later in this phase). The shared
// type from utils/jotai has additional optional coalesce fields but is
// structurally compatible.

export type IHistoryState<S> = IHistoryStateShared<S>;

export const MAX_HISTORY = 50;

/** Legacy history reducer, exported for ElementPlacer/FormDesigner which still wrap it.
 *  After those are migrated to createHistoryAtomStore this can be removed. */
export const historyReducer = buildHistoryReducer<ILayoutDesignerState, LayoutDesignerAction>({
    innerReducer,
    nonHistoryActions: NON_HISTORY_ACTIONS,
    preserveOnUndoRedo: PRESERVE_ON_UNDO_REDO,
    coalesce: { getKey: getCoalesceKey, debounceMs: 500 },
});

// ── Contexts (embeddable API) ────────────────────────────────────────
//
// Uses use-context-selector's createContext for state (enables fine-grained
// proxy tracking via createTrackedSelector -- same ergonomics as react-tracked's
// createContainer). Dispatch uses plain React.createContext (stable ref).
//
// Outer designers (ElementPlacer, FormDesigner) provide these contexts from
// their own unified state, so layout components work without prop drilling.

export interface ILayoutDesignerContextState extends ILayoutDesignerState {
    canUndo: boolean;
    canRedo: boolean;
}

const defaultState: ILayoutDesignerContextState = {
    root: { id: 'root', layout: 'stack', elements: [] },
    name: '',
    label: '',
    bundle: '',
    canUndo: false,
    canRedo: false,
};

export const LayoutStateContext = React.createContext<ILayoutDesignerContextState>(defaultState);
export const LayoutDispatchContext = React.createContext<(action: LayoutDesignerAction) => void>(() => {});

const useLayoutDesignerState = (): ILayoutDesignerContextState => useContext(LayoutStateContext);
const useLayoutDesignerDispatch = () => useContext(LayoutDispatchContext);

// ── Standalone Store + Provider ──────────────────────────────────────
//
// State-only Pattern-P store; history is managed by the central <HistoryProvider>
// (see _shared/HistoryProvider). The bridge wraps dispatch to record snapshots
// into the coordinator and registers a setter for undo/redo restore.
//
// When LayoutDesigner is embedded inside ElementPlacer/FormDesigner via the
// legacy bridge mechanism, those outer designers provide their own
// LayoutStateContext / LayoutDispatchContext values directly — this Provider
// is NOT used in that case.

const Store = createScopedReducerStore<ILayoutDesignerState, LayoutDesignerAction>({
    reducer: innerReducer,
    name: 'LayoutDesigner',
});

const MODULE_ID = 'layout';

interface LayoutDesignerProviderProps {
    children: React.ReactNode;
    root: ILayoutRegion;
    sidebarRail?: ILayoutSidebarRail;
    name: string;
    label: string;
    bundle: string;
    template?: boolean;
    _hid?: string;
    layoutSchema?: ISchema;
}

/** Wraps children with the state store + the React contexts the layout
 *  components read from. Must be mounted inside `<HistoryProvider>` — the
 *  bridge throws via `useHistory()` if absent. */
/**
 * Normalise a layout root for the designer: convert deprecated `collapse`
 * elements into the merged `fieldset` (collapsible + subtitle1 label). The
 * designer then only ever deals with `fieldset`; on save the upgraded shape is
 * written. Runtime rendering keeps a compat path for layouts not yet re-saved.
 */
export function normalizeLayoutCollapse(region: ILayoutRegion): ILayoutRegion {
    const mapRegion = (r: ILayoutRegion): ILayoutRegion => ({
        ...r,
        elements: (r.elements ?? []).map(mapElement),
    });
    const mapElement = (el: ILayoutElement): ILayoutElement => {
        if ('collapse' in el && el.collapse) {
            const c = el.collapse;
            return {
                fieldset: {
                    id: c.id,
                    props: {
                        label: c.props.title,
                        collapsible: true,
                        defaultOpen: c.props.defaultOpen ?? false,
                        labelVariant: 'subtitle1',
                        region: mapRegion(c.props.region),
                    },
                },
            };
        }
        if ('fieldset' in el && el.fieldset) {
            return { ...el, fieldset: { ...el.fieldset, props: { ...el.fieldset.props, region: mapRegion(el.fieldset.props.region) } } };
        }
        if ('wrapper' in el && el.wrapper) {
            return { ...el, wrapper: { ...el.wrapper, props: { ...el.wrapper.props, region: mapRegion(el.wrapper.props.region) } } };
        }
        if ('region' in el && el.region) {
            return { ...el, region: mapRegion(el.region) };
        }
        if ('tabs' in el && el.tabs) {
            return { ...el, tabs: { ...el.tabs, props: { ...el.tabs.props, tabs: el.tabs.props.tabs.map(t => ({ ...t, region: mapRegion(t.region) })) } } };
        }
        if ('fixToTop' in el && el.fixToTop) {
            return { ...el, fixToTop: { ...el.fixToTop, props: { ...el.fixToTop.props, region: mapRegion(el.fixToTop.props.region) } } };
        }
        if ('pageArea' in el && el.pageArea) {
            return { ...el, pageArea: { ...el.pageArea, props: { ...el.pageArea.props, region: mapRegion(el.pageArea.props.region) } } };
        }
        return el;
    };
    return mapRegion(region);
}

function LayoutDesignerProvider(props: LayoutDesignerProviderProps) {
    const initialState: ILayoutDesignerState = {
        root: normalizeLayoutCollapse(props.root),
        sidebarRail: props.sidebarRail,
        name: props.name,
        label: props.label,
        bundle: props.bundle,
        template: props.template,
        _hid: props._hid,
        layoutSchema: props.layoutSchema,
    };

    return (
        <Store.Provider initialState={initialState}>
            <LayoutDesignerBridge>{props.children}</LayoutDesignerBridge>
        </Store.Provider>
    );
}

/** Bridge:
 *  - Reads state via the scoped store and exposes it via LayoutStateContext.
 *  - Wraps dispatch to record (prevState → action → nextState) snapshots into
 *    the central HistoryProvider for history-eligible actions.
 *  - Registers a setter that restores state during undo/redo, preserving
 *    UI-only fields (selectedPath, layoutSchema, advancedMode, pageAreaPreview) by merging
 *    them from the current state.
 */
function LayoutDesignerBridge({ children }: { children: React.ReactNode }) {
    const state = Store.useState();
    const rawDispatch = Store.useDispatch();
    const instanceId = useContext(Store.InstanceContext);
    const history = useHistory();
    const { getCurrentState, setCurrentState } = Store.useStateAccess();

    // Register the state setter for undo/redo restore. UI-only fields are
    // preserved against the current state at restore time so undoing a value
    // change doesn't yank the user's selection out from under them.
    useEffect(() => {
        if (!instanceId) return;
        return history.registerSetter(MODULE_ID, (incoming) => {
            const incomingState = incoming as ILayoutDesignerState;
            const current = getCurrentState(instanceId);
            const merged: ILayoutDesignerState = {
                ...incomingState,
                selectedPath: current?.selectedPath,
                layoutSchema: current?.layoutSchema ?? incomingState.layoutSchema,
                advancedMode: current?.advancedMode,
                pageAreaPreview: current?.pageAreaPreview,
            };
            setCurrentState(instanceId, merged);
        });
    }, [history, instanceId, getCurrentState, setCurrentState]);

    // Wrapped dispatch: history-eligible actions get recorded as snapshots.
    // Non-history actions (selection, schema, advanced toggle, undo/redo) pass
    // through unrecorded.
    const dispatch = useMemo<(action: LayoutDesignerAction) => void>(() => {
        return (action) => {
            if (!instanceId || NON_HISTORY_ACTIONS.has(action.type)) {
                rawDispatch(action);
                return;
            }
            const prev = getCurrentState(instanceId);
            rawDispatch(action);
            const next = getCurrentState(instanceId);
            if (!prev || !next || prev === next) return;
            history.push({
                moduleId: MODULE_ID,
                prevState: prev,
                nextState: next,
                mergeKey: getCoalesceKey(action) ?? undefined,
                debounceMs: 500,
            });
        };
    }, [history, instanceId, rawDispatch, getCurrentState]);

    // canUndo/canRedo are legacy fields on this context; the central
    // <DesignerHistoryButtons> reads from `useHistoryFlags()` directly. We keep
    // them as `false` so any leftover legacy IconButtons render disabled.
    const exposedState: ILayoutDesignerContextState = useMemo(
        () => ({ ...(state ?? defaultState), canUndo: false, canRedo: false }),
        [state],
    );

    return (
        <LayoutStateContext.Provider value={exposedState}>
            <LayoutDispatchContext.Provider value={dispatch}>
                {children}
            </LayoutDispatchContext.Provider>
        </LayoutStateContext.Provider>
    );
}

// ── Keyboard shortcuts ───────────────────────────────────────────────

export const useLayoutDesignerKeyboardShortcuts = () => {
    const dispatch = useLayoutDesignerDispatch();

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const isMod = e.metaKey || e.ctrlKey;
            if (isMod && e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                dispatch({ type: 'UNDO' });
            }
            if (isMod && e.key === 'z' && e.shiftKey) {
                e.preventDefault();
                dispatch({ type: 'REDO' });
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [dispatch]);
};

// ── Utilities ─────────────────────────────────────────────────────────

/** Get the block key from an element: { slot: {...} } → "slot" */
export function getElementKey(element: ILayoutElement): LayoutElementType {
    return Object.keys(element).find(k => k !== '_hid') as LayoutElementType;
}

/** Get the inner data of an element */
export function getElementData(element: ILayoutElement): any {
    const key = getElementKey(element);
    return (element as any)[key];
}

/** Rising ID counter per prefix — module-level fallback when no root is
 *  provided to `createDefaultElement`. Persists across instances and doesn't
 *  account for IDs already in a loaded layout, so callers should pass `root`
 *  whenever possible to get instance-aware, collision-free IDs. */
const idCounters: Record<string, number> = {};

export function nextId(prefix: string): string {
    idCounters[prefix] = (idCounters[prefix] ?? 0) + 1;
    return `${prefix}-${idCounters[prefix]}`;
}

/** Walk a layout root and collect every element id (including nested
 *  regions, tabs, etc.) so new IDs can be picked without collisions. */
export function collectExistingIds(root: ILayoutRegion): Set<string> {
    const ids = new Set<string>();
    const walkRegion = (region: ILayoutRegion) => {
        ids.add(region.id);
        for (const el of region.elements) walkElement(el);
    };
    const walkElement = (el: ILayoutElement) => {
        if ('slot' in el) {
            ids.add(el.slot.id);
        } else if ('heading' in el) {
            ids.add(el.heading.id);
        } else if ('region' in el) {
            walkRegion(el.region as ILayoutRegion);
        } else if ('fieldset' in el) {
            ids.add(el.fieldset.id);
            walkRegion(el.fieldset.props.region);
        } else if ('wrapper' in el) {
            ids.add(el.wrapper.id);
            walkRegion(el.wrapper.props.region);
        } else if ('collapse' in el) {
            ids.add(el.collapse.id);
            walkRegion(el.collapse.props.region);
        } else if ('tabs' in el) {
            ids.add(el.tabs.id);
            for (const tab of el.tabs.props.tabs) {
                ids.add(tab.id);
                walkRegion(tab.region);
            }
        } else if ('fixToTop' in el) {
            ids.add(el.fixToTop.id);
            walkRegion(el.fixToTop.props.region);
        } else if ('pageArea' in el) {
            ids.add(el.pageArea.id);
            walkRegion(el.pageArea.props.region);
        }
    };
    walkRegion(root);
    return ids;
}

/** Pick the next free numeric-suffix id for a given prefix that isn't yet
 *  in `used`. e.g. with `slot-1`/`slot-3` used → returns `slot-4`. */
function nextFreeId(prefix: string, used: Set<string>): string {
    let max = 0;
    const re = new RegExp(`^${prefix.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}-(\\d+)$`);
    for (const id of used) {
        const m = id.match(re);
        if (m) {
            const n = parseInt(m[1], 10);
            if (n > max) max = n;
        }
    }
    return `${prefix}-${max + 1}`;
}

/** Create a new element of the given type with defaults. When `root` is
 *  passed, IDs are picked by scanning the existing tree for collisions —
 *  prefer this path so a fresh slot lands at e.g. `slot-5` instead of
 *  re-using `slot-1` and breaking placements. */
export function createDefaultElement(
    type: LayoutElementType,
    options?: { regionLayout?: 'stack' | 'grid'; pageArea?: PageAreaKind; root?: ILayoutRegion },
): ILayoutElement {
    const used = options?.root ? collectExistingIds(options.root) : null;
    const id = (prefix: string) => {
        if (used) {
            const fresh = nextFreeId(prefix, used);
            used.add(fresh); // reserve so further `id()` calls in this same element don't collide
            return fresh;
        }
        return nextId(prefix);
    };
    switch (type) {
        case 'slot':
            return { slot: { id: id('slot') } };
        case 'heading':
            return { heading: { id: id('heading'), props: { text: 'New Heading', level: 2 } } };
        case 'region': {
            const regionLayout = options?.regionLayout ?? 'stack';
            return {
                region: {
                    id: id('region'),
                    layout: regionLayout,
                    ...(regionLayout === 'grid' ? { columns: [{ span: 6 }, { span: 6 }] } : {}),
                    gap: 'sm',
                    elements: [],
                },
            };
        }
        case 'tabs': {
            const tabId = id('tab');
            return {
                tabs: {
                    id: id('tabs'),
                    props: {
                        defaultTab: tabId,
                        tabs: [
                            {
                                id: tabId,
                                label: 'Tab 1',
                                region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                            },
                        ],
                    },
                },
            };
        }
        case 'collapse':
            return {
                collapse: {
                    id: id('collapse'),
                    props: {
                        title: 'Collapse',
                        defaultOpen: false,
                        region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'fieldset':
            return {
                fieldset: {
                    id: id('fieldset'),
                    props: {
                        label: 'Fieldset',
                        region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'wrapper':
            return {
                wrapper: {
                    id: id('wrapper'),
                    props: {
                        variant: 'card',
                        region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'fixToTop':
            return {
                fixToTop: {
                    id: id('fixToTop'),
                    props: {
                        region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'pageArea':
            return {
                pageArea: {
                    id: id('pageArea'),
                    props: {
                        area: options?.pageArea ?? 'headerMedia',
                        region: { id: id('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
    }
}

/** Human-readable label for element types */
export const ELEMENT_TYPE_LABELS: Record<LayoutElementType, string> = {
    slot: 'Slot',
    heading: 'Heading',
    region: 'Region',
    tabs: 'Tabs',
    collapse: 'Collapse',
    fieldset: 'Fieldset',
    wrapper: 'Wrapper',
    fixToTop: 'Fix to Top',
    pageArea: 'Page Area',
};

/** Human-readable names of the page areas (palette, canvas caption, settings). */
export const PAGE_AREA_LABELS: Record<PageAreaKind, string> = {
    headerMedia: 'Header media',
    headerMeta: 'Header meta line',
};

export {
    LayoutDesignerProvider,
    useLayoutDesignerState,
    useLayoutDesignerDispatch,
};
