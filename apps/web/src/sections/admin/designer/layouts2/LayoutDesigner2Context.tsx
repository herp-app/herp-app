import type { ILayout2Region, ILayout2Element, ISchema, Layout2GridSpan } from 'herp-types';
import React, { useCallback, useContext, useEffect } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { produce } from 'immer';
import { untrackDeep } from '../../../../utils/helper';
import _ from 'lodash';

// ── Types ─────────────────────────────────────────────────────────────

export type Layout2ElementType = 'slot' | 'heading' | 'region' | 'tabs' | 'collapse' | 'fieldset' | 'fixToTop';

/** Path to navigate the layout tree. e.g. ["root", "elements", 0, "region", "elements", 1] */
export type ElementPath = (string | number)[];

export interface ILayoutDesigner2State {
    root: ILayout2Region;
    name: string;
    label: string;
    bundle: string;
    template?: boolean;
    _hid?: string;
    selectedPath?: ElementPath;
    layoutSchema?: ISchema;
    advancedMode?: boolean;
}

// ── Actions ───────────────────────────────────────────────────────────

export type LayoutDesigner2Action =
    // Element operations (push to history)
    | { type: 'ELEMENT_ADD'; parentPath: ElementPath; element: ILayout2Element; index?: number }
    | { type: 'ELEMENT_REMOVE'; path: ElementPath }
    | { type: 'ELEMENT_MOVE'; fromPath: ElementPath; toParentPath: ElementPath; toIndex: number }
    | { type: 'ELEMENT_UPDATE'; path: ElementPath; element: ILayout2Element }
    // Region operations
    | { type: 'REGION_UPDATE'; path: ElementPath; region: Partial<ILayout2Region> }
    // Root operations
    | { type: 'ROOT_UPDATE'; root: Partial<ILayout2Region> }
    | { type: 'META_UPDATE'; name?: string; label?: string; bundle?: string; template?: boolean }
    // UI (no history)
    | { type: 'SELECT'; path: ElementPath }
    | { type: 'DESELECT' }
    | { type: 'SET_SCHEMA'; schema: ISchema }
    | { type: 'TOGGLE_ADVANCED' }
    // History
    | { type: 'UNDO' }
    | { type: 'REDO' };

export const NON_HISTORY_ACTIONS = new Set<LayoutDesigner2Action['type']>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'UNDO', 'REDO',
]);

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
export function redistributeColumns(count: number): Array<{ span: Layout2GridSpan }> {
    if (count <= 0) return [];
    const base = Math.floor(12 / count) as Layout2GridSpan;
    const remainder = 12 - base * count;
    return Array.from({ length: count }, (_, i) => ({
        span: (i < remainder ? base + 1 : base) as Layout2GridSpan,
    }));
}

/** If the region at `path` is a grid, adjust its columns to match its element count */
export function adjustGridColumns(draft: any, regionPath: ElementPath) {
    const region = getByPath(draft, regionPath) as ILayout2Region | undefined;
    if (!region || region.layout !== 'grid' || !region.columns) return;
    const count = region.elements.length;
    if (count !== region.columns.length) {
        region.columns = redistributeColumns(count);
    }
}

// ── Inner Reducer ─────────────────────────────────────────────────────

export const innerReducer = (state: ILayoutDesigner2State, action: LayoutDesigner2Action): ILayoutDesigner2State => {
    return produce(state, draft => {
        switch (action.type) {
            case 'ELEMENT_ADD': {
                const elements = getByPath(draft, [...action.parentPath, 'elements']) as ILayout2Element[];
                if (elements) {
                    const idx = action.index ?? elements.length;
                    elements.splice(idx, 0, action.element);
                    adjustGridColumns(draft, action.parentPath);
                }
                break;
            }
            case 'ELEMENT_REMOVE': {
                const arrPath = parentElementsPath(action.path);
                const idx = elementIndex(action.path);
                const elements = getByPath(draft, arrPath) as ILayout2Element[];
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
                const fromArr = getByPath(draft, parentElementsPath(action.fromPath)) as ILayout2Element[];
                const fromIdx = elementIndex(action.fromPath);
                if (!fromArr || fromIdx < 0) break;

                const toArr = getByPath(draft, [...action.toParentPath, 'elements']) as ILayout2Element[];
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
        }
    });
};

// ── History ───────────────────────────────────────────────────────────

export interface IHistoryState<S> {
    past: S[];
    present: S;
    future: S[];
}

export const MAX_HISTORY = 50;

export const historyReducer = (
    historyState: IHistoryState<ILayoutDesigner2State>,
    action: LayoutDesigner2Action,
): IHistoryState<ILayoutDesigner2State> => {
    switch (action.type) {
        case 'UNDO': {
            if (historyState.past.length === 0) return historyState;
            const previous = historyState.past[historyState.past.length - 1];
            return {
                past: historyState.past.slice(0, -1),
                present: {
                    ...previous,
                    selectedPath: historyState.present.selectedPath,
                    layoutSchema: historyState.present.layoutSchema,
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
                    layoutSchema: historyState.present.layoutSchema,
                },
                future: historyState.future.slice(1),
            };
        }
        default: {
            const newPresent = innerReducer(historyState.present, action);
            if (newPresent === historyState.present) return historyState;

            if (NON_HISTORY_ACTIONS.has(action.type)) {
                return { ...historyState, present: newPresent };
            }

            const newPast = [...historyState.past, historyState.present].slice(-MAX_HISTORY);
            return { past: newPast, present: newPresent, future: [] };
        }
    }
};

// ── Contexts (embeddable API) ────────────────────────────────────────
//
// Uses use-context-selector's createContext for state (enables fine-grained
// proxy tracking via createTrackedSelector — identical to what createContainer
// does internally). Dispatch uses plain React.createContext (stable ref).
//
// Consumers can provide these contexts from their own unified state to embed
// layout2 components without any prop drilling or component changes.

export interface ILayoutDesigner2ContextState extends ILayoutDesigner2State {
    canUndo: boolean;
    canRedo: boolean;
}

const defaultState: ILayoutDesigner2ContextState = {
    root: { id: 'root', layout: 'stack', elements: [] },
    name: '',
    label: '',
    bundle: '',
    canUndo: false,
    canRedo: false,
};

export const Layout2StateContext = createSelectorContext<ILayoutDesigner2ContextState>(defaultState);
export const Layout2DispatchContext = React.createContext<(action: LayoutDesigner2Action) => void>(() => {});

// Tracked state hook — proxy-based, only re-renders when accessed properties change
const useLayout2Selector = <S,>(selector: (state: ILayoutDesigner2ContextState) => S): S =>
    useContextSelector(Layout2StateContext, selector);

const useLayoutDesigner2State = createTrackedSelector(useLayout2Selector);

const useLayoutDesigner2Dispatch = () => {
    const dispatch = useContext(Layout2DispatchContext);
    return useCallback((action: LayoutDesigner2Action) => {
        dispatch(untrackDeep(action));
    }, [dispatch]);
};

// ── Standalone Provider ──────────────────────────────────────────────
//
// For the standalone layout2 designer. Manages its own useReducer + history.
// Consumers (form designer, view designer) provide their own state via
// Layout2StateContext.Provider + Layout2DispatchContext.Provider instead.

function LayoutDesigner2Provider({ children, ...props }: {
    children: React.ReactNode;
    root: ILayout2Region;
    name: string;
    label: string;
    bundle: string;
    template?: boolean;
    _hid?: string;
    layoutSchema?: ISchema;
}) {
    const initialInner: ILayoutDesigner2State = {
        root: props.root,
        name: props.name,
        label: props.label,
        bundle: props.bundle,
        template: props.template,
        _hid: props._hid,
        layoutSchema: props.layoutSchema,
    };

    const initialHistory: IHistoryState<ILayoutDesigner2State> = {
        past: [],
        present: initialInner,
        future: [],
    };

    const [historyState, historyDispatch] = React.useReducer(historyReducer, initialHistory);

    const exposedState: ILayoutDesigner2ContextState = {
        ...historyState.present,
        canUndo: historyState.past.length > 0,
        canRedo: historyState.future.length > 0,
    };

    return (
        <Layout2StateContext.Provider value={exposedState}>
            <Layout2DispatchContext.Provider value={historyDispatch}>
                {children}
            </Layout2DispatchContext.Provider>
        </Layout2StateContext.Provider>
    );
}

// Keyboard shortcuts
export const useLayoutDesigner2KeyboardShortcuts = () => {
    const dispatch = useLayoutDesigner2Dispatch();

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
export function getElementKey(element: ILayout2Element): Layout2ElementType {
    return Object.keys(element).find(k => k !== '_hid') as Layout2ElementType;
}

/** Get the inner data of an element */
export function getElementData(element: ILayout2Element): any {
    const key = getElementKey(element);
    return (element as any)[key];
}

/** Rising ID counter per prefix */
const idCounters: Record<string, number> = {};

export function nextId(prefix: string): string {
    idCounters[prefix] = (idCounters[prefix] ?? 0) + 1;
    return `${prefix}-${idCounters[prefix]}`;
}

/** Create a new element of the given type with defaults */
export function createDefaultElement(type: Layout2ElementType, options?: { regionLayout?: 'stack' | 'grid' }): ILayout2Element {
    switch (type) {
        case 'slot':
            return { slot: { id: nextId('slot') } };
        case 'heading':
            return { heading: { id: nextId('heading'), props: { text: 'New Heading', level: 2 } } };
        case 'region': {
            const regionLayout = options?.regionLayout ?? 'stack';
            return {
                region: {
                    id: nextId('region'),
                    layout: regionLayout,
                    ...(regionLayout === 'grid' ? { columns: [{ span: 6 }, { span: 6 }] } : {}),
                    gap: 'sm',
                    elements: [],
                },
            };
        }
        case 'tabs': {
            const tabId = nextId('tab');
            return {
                tabs: {
                    id: nextId('tabs'),
                    props: {
                        defaultTab: tabId,
                        tabs: [
                            {
                                id: tabId,
                                label: 'Tab 1',
                                region: { id: nextId('region'), layout: 'stack', gap: 'sm', elements: [] },
                            },
                        ],
                    },
                },
            };
        }
        case 'collapse':
            return {
                collapse: {
                    id: nextId('collapse'),
                    props: {
                        title: 'Collapse',
                        defaultOpen: false,
                        region: { id: nextId('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'fieldset':
            return {
                fieldset: {
                    id: nextId('fieldset'),
                    props: {
                        label: 'Fieldset',
                        region: { id: nextId('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
        case 'fixToTop':
            return {
                fixToTop: {
                    id: nextId('fixToTop'),
                    props: {
                        region: { id: nextId('region'), layout: 'stack', gap: 'sm', elements: [] },
                    },
                },
            };
    }
}

/** Human-readable label for element types */
export const ELEMENT_TYPE_LABELS: Record<Layout2ElementType, string> = {
    slot: 'Slot',
    heading: 'Heading',
    region: 'Region',
    tabs: 'Tabs',
    collapse: 'Collapse',
    fieldset: 'Fieldset',
    fixToTop: 'Fix to Top',
};

export {
    LayoutDesigner2Provider,
    useLayoutDesigner2State,
    useLayoutDesigner2Dispatch,
};
