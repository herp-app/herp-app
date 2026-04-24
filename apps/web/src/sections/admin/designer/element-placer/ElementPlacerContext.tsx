import type { ILayoutRegion, ISchema } from 'herp-types';
import React, { useCallback, useContext } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { untrackDeep } from '../../../../utils/helper';
import {
    type ILayoutDesignerContextState,
    type ElementPath,
    LayoutStateContext,
    LayoutDispatchContext,
} from '../layouts/LayoutDesignerContext';
import {
    elementPlacerInnerReducer,
    type IElementPlacerState,
    type IPlacedElement,
    type ElementPlacerAction,
} from './elementPlacerReducer';
import { createHistoryAtomStore, buildHistoryReducer, type IHistoryState as IHistoryStateShared } from '../../../../utils/jotai';

// Re-export types for consumers
export type { IElementPlacerState, IPlacedElement, ElementPlacerAction } from './elementPlacerReducer';
export type { ElementPath } from '../layouts/LayoutDesignerContext';

// ── Context State (extends inner state with undo/redo flags) ─────────

export interface IElementPlacerContextState<T extends IPlacedElement = IPlacedElement> extends IElementPlacerState<T> {
    canUndo: boolean;
    canRedo: boolean;
}

const defaultState: IElementPlacerContextState = {
    root: { id: 'root', layout: 'stack', elements: [] },
    layoutMeta: { name: '', label: '', bundle: '' },
    elements: [],
    slotAssignments: {},
    canUndo: false,
    canRedo: false,
};

// ── Contexts ─────────────────────────────────────────────────────────

export const ElementPlacerStateContext = createSelectorContext<IElementPlacerContextState>(defaultState);
export const ElementPlacerDispatchContext = React.createContext<(action: ElementPlacerAction) => void>(() => {});

// Tracked state hook -- proxy-based, only re-renders when accessed properties change
const useElementPlacerSelector = <S,>(selector: (state: IElementPlacerContextState) => S): S =>
    useContextSelector(ElementPlacerStateContext, selector);

const useElementPlacerState = createTrackedSelector(useElementPlacerSelector);

const useElementPlacerDispatch = () => {
    const dispatch = useContext(ElementPlacerDispatchContext);
    // Actions may carry react-tracked proxies (read from useElementPlacerState). Strip them
    // before dispatching so immer's produce gets plain objects.
    return useCallback((action: ElementPlacerAction) => {
        dispatch(untrackDeep(action));
    }, [dispatch]);
};

// ── Helper: extract layout view for bridging ────────────────────────

function extractLayoutView(state: IElementPlacerContextState): ILayoutDesignerContextState {
    return {
        root: state.root,
        name: state.layoutMeta.name,
        label: state.layoutMeta.label,
        bundle: state.layoutMeta.bundle,
        template: state.layoutMeta.template,
        _hid: state.layoutMeta._hid,
        layoutSchema: state.layoutSchema,
        selectedPath: state.selectedPath,
        advancedMode: state.advancedMode,
        canUndo: state.canUndo,
        canRedo: state.canRedo,
    };
}

// ── History + Coalescing ─────────────────────────────────────────────

const NON_HISTORY_ACTIONS = new Set<string>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'UNDO', 'REDO',
    'EDIT_ELEMENT', 'CLOSE_EDIT_ELEMENT',
]);

const PRESERVE_ON_UNDO_REDO: (keyof IElementPlacerState)[] = [
    'selectedPath',
    'editElementId',
    'layoutSchema',
    'advancedMode',
];

// Rapid update actions merge into the last history entry so text / slider edits
// don't flood the undo stack one keystroke per step.
const getCoalesceKey = (action: ElementPlacerAction): string | null => {
    switch (action.type) {
        // Layout actions delegated through the inner reducer
        case 'ELEMENT_UPDATE': return `ELEMENT_UPDATE:${action.path.join('.')}`;
        case 'REGION_UPDATE': return `REGION_UPDATE:${action.path.join('.')}`;
        case 'ROOT_UPDATE': return 'ROOT_UPDATE';
        case 'META_UPDATE': return 'META_UPDATE';
        // Placer-specific
        case 'PLACED_UPDATE': return `PLACED_UPDATE:${action.id}`;
        default: return null;
    }
};

// ── History Store ────────────────────────────────────────────────────

const Store = createHistoryAtomStore<IElementPlacerState, ElementPlacerAction>({
    innerReducer: elementPlacerInnerReducer as (s: IElementPlacerState, a: ElementPlacerAction) => IElementPlacerState,
    nonHistoryActions: NON_HISTORY_ACTIONS,
    preserveOnUndoRedo: PRESERVE_ON_UNDO_REDO,
    coalesce: { getKey: getCoalesceKey, debounceMs: 500 },
    name: 'ElementPlacer',
});

/** Legacy history reducer, kept for tests that still import it. Built from the same
 *  config as the store so behavior stays in sync. */
export const elementPlacerHistoryReducer = <T extends IPlacedElement>(
    historyState: IHistoryStateShared<IElementPlacerState<T>>,
    action: ElementPlacerAction<T>,
): IHistoryStateShared<IElementPlacerState<T>> => {
    const reducer = buildHistoryReducer<IElementPlacerState<T>, ElementPlacerAction<T>>({
        innerReducer: elementPlacerInnerReducer,
        nonHistoryActions: NON_HISTORY_ACTIONS,
        preserveOnUndoRedo: PRESERVE_ON_UNDO_REDO as (keyof IElementPlacerState<T>)[],
        coalesce: { getKey: getCoalesceKey as (a: ElementPlacerAction<T>) => string | null, debounceMs: 500 },
    });
    return reducer(historyState, action);
};

// ── Provider ─────────────────────────────────────────────────────────

function ElementPlacerProvider<T extends IPlacedElement>({ children, ...props }: {
    children: React.ReactNode;
    root: ILayoutRegion;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };
    elements?: T[];
    slotAssignments?: Record<string, string[]>;
    layoutSchema?: ISchema;
    templateLayoutHid?: string;
    templateLayoutLabel?: string;
}) {
    const initialState: IElementPlacerState<T> = {
        root: props.root,
        layoutMeta: props.layoutMeta,
        elements: props.elements ?? [],
        slotAssignments: props.slotAssignments ?? {},
        layoutSchema: props.layoutSchema,
        templateLayoutHid: props.templateLayoutHid,
        templateLayoutLabel: props.templateLayoutLabel,
    };

    return (
        <Store.Provider initialState={initialState as IElementPlacerState}>
            <ElementPlacerBridge>{children}</ElementPlacerBridge>
        </Store.Provider>
    );
}

/** Reads the Jotai store's state + dispatch and forwards them to both the
 *  ElementPlacer contexts AND the LayoutDesigner contexts. Downstream layout
 *  components thus see THIS store's state/dispatch -- shared history. */
function ElementPlacerBridge({ children }: { children: React.ReactNode }) {
    const state = Store.useState() ?? defaultState;
    const dispatch = Store.useDispatch();
    const exposedState = state as IElementPlacerContextState;
    const layoutState = extractLayoutView(exposedState);

    return (
        <ElementPlacerStateContext.Provider value={exposedState}>
            <ElementPlacerDispatchContext.Provider value={dispatch}>
                <LayoutStateContext.Provider value={layoutState}>
                    <LayoutDispatchContext.Provider value={dispatch as any}>
                        {children}
                    </LayoutDispatchContext.Provider>
                </LayoutStateContext.Provider>
            </ElementPlacerDispatchContext.Provider>
        </ElementPlacerStateContext.Provider>
    );
}

export {
    ElementPlacerProvider,
    useElementPlacerState,
    useElementPlacerDispatch,
};
