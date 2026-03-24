import type { ILayoutRegion, ISchema } from 'herp-types';
import React, { useCallback, useContext } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { untrackDeep } from '../../../../utils/helper';
import {
    type ILayoutDesignerContextState,
    type ElementPath,
    type IHistoryState,
    LayoutStateContext,
    LayoutDispatchContext,
} from '../layouts/LayoutDesignerContext';
import {
    elementPlacerHistoryReducer,
    type IElementPlacerState,
    type IPlacedElement,
    type ElementPlacerAction,
} from './elementPlacerReducer';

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

// Tracked state hook — proxy-based, only re-renders when accessed properties change
const useElementPlacerSelector = <S,>(selector: (state: IElementPlacerContextState) => S): S =>
    useContextSelector(ElementPlacerStateContext, selector);

const useElementPlacerState = createTrackedSelector(useElementPlacerSelector);

const useElementPlacerDispatch = () => {
    const dispatch = useContext(ElementPlacerDispatchContext);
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
    const initialInner: IElementPlacerState<T> = {
        root: props.root,
        layoutMeta: props.layoutMeta,
        elements: props.elements ?? [],
        slotAssignments: props.slotAssignments ?? {},
        layoutSchema: props.layoutSchema,
        templateLayoutHid: props.templateLayoutHid,
        templateLayoutLabel: props.templateLayoutLabel,
    };

    const initialHistory: IHistoryState<IElementPlacerState<T>> = {
        past: [],
        present: initialInner,
        future: [],
    };

    const [historyState, historyDispatch] = React.useReducer(
        elementPlacerHistoryReducer<T>,
        initialHistory,
    );

    const exposedState: IElementPlacerContextState<T> = {
        ...historyState.present,
        canUndo: historyState.past.length > 0,
        canRedo: historyState.future.length > 0,
    };

    // Bridge layout contexts so all LayoutDesigner components work unchanged
    const layoutState = extractLayoutView(exposedState as IElementPlacerContextState);

    return (
        <ElementPlacerStateContext.Provider value={exposedState as IElementPlacerContextState}>
            <ElementPlacerDispatchContext.Provider value={historyDispatch as (action: ElementPlacerAction) => void}>
                <LayoutStateContext.Provider value={layoutState}>
                    <LayoutDispatchContext.Provider value={historyDispatch as any}>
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
