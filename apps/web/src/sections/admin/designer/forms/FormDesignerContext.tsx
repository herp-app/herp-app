import type {
    IField,
    IFieldTypeInformation,
    IFieldWidget,
    IForm,
    ILayoutRegion,
    ISchema,
} from 'herp-types';
import React, { useCallback, useContext } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { untrackDeep } from '../../../../utils/helper';
import {
    type ILayoutDesignerContextState,
    type LayoutDesignerAction,
    type ElementPath,
    type IHistoryState,
    LayoutStateContext,
    LayoutDispatchContext,
} from '../layouts/LayoutDesignerContext';
import {
    ElementPlacerStateContext,
    ElementPlacerDispatchContext,
    type IElementPlacerContextState,
    type ElementPlacerAction,
    type IPlacedElement,
} from '../element-placer/ElementPlacerContext';
import { formDesignerHistoryReducer } from './formDesignerReducer';

// Re-export for consumers
export { resolveElementWithParent } from './formDesignerReducer';

// ── Types ─────────────────────────────────────────────────────────────

export interface IFormDesignerFieldConfiguration<F extends IField = IField> extends IPlacedElement {
    configuration: F;
    id: string;
    isNew?: boolean;
    isReused?: boolean;
    parent: string;
}

export interface IFormDesignerState {
    // Layout tree (main form)
    root: ILayoutRegion;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };

    // Sub-layouts for document/block fields (keyed by field HID)
    subLayouts: Record<string, {
        root: ILayoutRegion;
        meta: { name: string; label: string; _hid?: string };
        templateLayoutHid?: string;
        templateLayoutLabel?: string;
        /** 'stack' = no layout (fields stacked), 'widget' = layout saved on widget, 'form-override' = layout saved on form */
        layoutMode: 'stack' | 'widget' | 'form-override';
    }>;

    // Fields
    elements: IFormDesignerFieldConfiguration[];
    slotAssignments: Record<string, string[]>;           // slotId -> ordered field ids
    subSlotAssignments: Record<string, Record<string, string[]>>; // fieldHid -> { slotId -> ordered fieldIds }

    // Widgets: keyed by `${fieldElementId}:input` or `${fieldElementId}:display`
    widgets: Record<string, IFieldWidget>;
    deletedWidgetHids: string[];

    // Metadata
    formConfiguration: IForm;
    fieldTypes: IFieldTypeInformation[];
    deletedFieldNames: string[];
    layoutSchema?: ISchema;

    // Template mode: reference a layout template instead of saving a custom layout
    templateLayoutHid?: string; // When set, layout is from a template (read-only)
    templateLayoutLabel?: string;

    // UI (non-history)
    selectedPath?: ElementPath;
    editFieldById?: string;
    advancedMode?: boolean;
    activeSubLayout?: string; // field HID of active sub-layout
}

// ── Actions ───────────────────────────────────────────────────────────

export type FormDesignerAction =
    // Layout actions (delegated to innerReducer)
    | LayoutDesignerAction
    // Field operations
    | { type: 'FIELD_SET'; field: IFormDesignerFieldConfiguration }
    | { type: 'FIELD_CONFIG_UPDATE'; id: string; configuration: Partial<IField> }
    | { type: 'FIELD_DELETE'; id: string }
    // Slot operations
    | { type: 'SLOT_ASSIGN'; slotId: string; fieldId: string; index?: number }
    | { type: 'SLOT_UNASSIGN'; slotId: string; fieldId: string; clearSubSlots?: boolean }
    | { type: 'SLOT_REORDER'; slotId: string; fieldId: string; toIndex: number }
    | { type: 'SLOT_MOVE_FIELD'; fieldId: string; fromSlotId: string; toSlotId: string; toIndex?: number }
    // Sub-layout operations
    | { type: 'SUB_LAYOUT_SET'; fieldHid: string; root: ILayoutRegion; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string; layoutMode: 'stack' | 'widget' | 'form-override' }
    | { type: 'SUB_LAYOUT_UPDATE'; fieldHid: string; action: LayoutDesignerAction }
    | { type: 'SUB_LAYOUT_SET_MODE'; fieldHid: string; layoutMode: 'stack' | 'widget' | 'form-override' }
    | { type: 'SUB_SLOT_ASSIGN'; fieldHid: string; slotId: string; fieldId: string; index?: number }
    | { type: 'SUB_SLOT_UNASSIGN'; fieldHid: string; slotId: string; fieldId: string }
    // Form config
    | { type: 'FORM_CONFIGURATION_SET'; formConfiguration: Partial<IForm> }
    // Template
    | { type: 'SET_LAYOUT_TEMPLATE'; templateLayoutHid: string; root: ILayoutRegion; label?: string }
    | { type: 'CLEAR_LAYOUT_TEMPLATE' }
    // Sub-layout template
    | { type: 'SET_SUB_LAYOUT_TEMPLATE'; fieldHid: string; templateLayoutHid: string; root: ILayoutRegion; label?: string }
    | { type: 'CLEAR_SUB_LAYOUT_TEMPLATE'; fieldHid: string }
    // Sub-layout selection (non-history)
    | { type: 'SUB_LAYOUT_SELECT'; fieldHid: string; path: ElementPath }
    | { type: 'SUB_LAYOUT_DESELECT' }
    // Widgets
    | { type: 'WIDGET_SET'; key: string; widget: IFieldWidget }
    | { type: 'WIDGET_REMOVE'; key: string }
    // UI (non-history)
    | { type: 'EDIT_FIELD'; id: string }
    | { type: 'CLOSE_EDIT_FIELD' }
    | { type: 'SET_ACTIVE_SUB_LAYOUT'; fieldHid?: string };

// ── Contexts ──────────────────────────────────────────────────────────

export interface IFormDesignerContextState extends IFormDesignerState {
    canUndo: boolean;
    canRedo: boolean;
}

const defaultState: IFormDesignerContextState = {
    root: { id: 'root', layout: 'stack', elements: [] },
    layoutMeta: { name: '', label: '', bundle: '' },
    subLayouts: {},
    elements: [],
    slotAssignments: {},
    subSlotAssignments: {},
    widgets: {},
    deletedWidgetHids: [],
    formConfiguration: {} as IForm,
    fieldTypes: [],
    deletedFieldNames: [],
    canUndo: false,
    canRedo: false,
};

export const FormDesignerStateContext = createSelectorContext<IFormDesignerContextState>(defaultState);
export const FormDesignerDispatchContext = React.createContext<(action: FormDesignerAction) => void>(() => {});

// Tracked state hook — proxy-based, only re-renders when accessed properties change
const useFormDesignerSelector = <S,>(selector: (state: IFormDesignerContextState) => S): S =>
    useContextSelector(FormDesignerStateContext, selector);

const useFormDesignerState = createTrackedSelector(useFormDesignerSelector);

const useFormDesignerDispatch = () => {
    const dispatch = useContext(FormDesignerDispatchContext);
    return useCallback((action: FormDesignerAction) => {
        dispatch(untrackDeep(action));
    }, [dispatch]);
};

// ── Helper: extract layout view for bridging ───────────────────────────

function extractLayoutView(state: IFormDesignerContextState): ILayoutDesignerContextState {
    return {
        root: state.root,
        name: state.layoutMeta.name,
        label: state.layoutMeta.label,
        bundle: state.layoutMeta.bundle,
        template: state.layoutMeta.template,
        _hid: state.layoutMeta._hid,
        layoutSchema: state.layoutSchema,
        // Only show selectedPath in main canvas when no sub-layout is active
        selectedPath: state.activeSubLayout ? undefined : state.selectedPath,
        advancedMode: state.advancedMode,
        canUndo: state.canUndo,
        canRedo: state.canRedo,
    };
}

// ── Provider ──────────────────────────────────────────────────────────

function FormDesignerProvider({ children, ...props }: {
    children: React.ReactNode;
    root: ILayoutRegion;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };
    subLayouts?: Record<string, { root: ILayoutRegion; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string; layoutMode: 'stack' | 'widget' | 'form-override' }>;
    elements: IFormDesignerFieldConfiguration[];
    slotAssignments: Record<string, string[]>;
    subSlotAssignments?: Record<string, Record<string, string[]>>;
    formConfiguration: IForm;
    fieldTypes: IFieldTypeInformation[];
    layoutSchema?: ISchema;
    templateLayoutHid?: string;
    templateLayoutLabel?: string;
}) {
    // Extract existing widgets from field configurations into the widgets map
    const initialWidgets: Record<string, IFieldWidget> = {};
    for (const elem of props.elements) {
        const cfg = elem.configuration;
        if (cfg.defaultInputWidget && typeof cfg.defaultInputWidget === 'object' && cfg.defaultInputWidget.widgetType) {
            initialWidgets[`${elem.id}:input`] = cfg.defaultInputWidget as IFieldWidget;
        }
        if (cfg.defaultDisplayWidget && typeof cfg.defaultDisplayWidget === 'object' && cfg.defaultDisplayWidget.widgetType) {
            initialWidgets[`${elem.id}:display`] = cfg.defaultDisplayWidget as IFieldWidget;
        }
    }

    const initialInner: IFormDesignerState = {
        root: props.root,
        layoutMeta: props.layoutMeta,
        subLayouts: props.subLayouts ?? {},
        elements: props.elements,
        slotAssignments: props.slotAssignments,
        subSlotAssignments: props.subSlotAssignments ?? {},
        widgets: initialWidgets,
        deletedWidgetHids: [],
        formConfiguration: props.formConfiguration,
        fieldTypes: props.fieldTypes,
        deletedFieldNames: [],
        layoutSchema: props.layoutSchema,
        templateLayoutHid: props.templateLayoutHid,
        templateLayoutLabel: props.templateLayoutLabel,
    };

    const initialHistory: IHistoryState<IFormDesignerState> = {
        past: [],
        present: initialInner,
        future: [],
    };

    const [historyState, historyDispatch] = React.useReducer(formDesignerHistoryReducer, initialHistory);

    const exposedState: IFormDesignerContextState = {
        ...historyState.present,
        canUndo: historyState.past.length > 0,
        canRedo: historyState.future.length > 0,
    };

    // Bridge layout contexts so all layout components work unchanged
    const layoutState = extractLayoutView(exposedState);

    // Bridge ElementPlacer contexts so ElementPlacer UI components work inside FormDesigner
    const elementPlacerState: IElementPlacerContextState<IFormDesignerFieldConfiguration> = {
        root: exposedState.root,
        layoutMeta: exposedState.layoutMeta,
        elements: exposedState.elements,
        slotAssignments: exposedState.slotAssignments,
        templateLayoutHid: exposedState.activeSubLayout
            ? exposedState.subLayouts[exposedState.activeSubLayout]?.templateLayoutHid
            : exposedState.templateLayoutHid,
        templateLayoutLabel: exposedState.activeSubLayout
            ? exposedState.subLayouts[exposedState.activeSubLayout]?.templateLayoutLabel
            : exposedState.templateLayoutLabel,
        layoutSchema: exposedState.layoutSchema,
        selectedPath: exposedState.selectedPath,
        editElementId: exposedState.editFieldById,
        advancedMode: exposedState.advancedMode,
        canUndo: exposedState.canUndo,
        canRedo: exposedState.canRedo,
    };

    // Translate ElementPlacer actions → FormDesigner actions
    const elementPlacerDispatch = useCallback((action: ElementPlacerAction<IFormDesignerFieldConfiguration>) => {
        switch (action.type) {
            case 'PLACED_SET':
                historyDispatch({ type: 'FIELD_SET', field: action.element });
                break;
            case 'PLACED_UPDATE':
                historyDispatch({ type: 'FIELD_CONFIG_UPDATE', id: action.id, configuration: action.data as Partial<IField> });
                break;
            case 'PLACED_DELETE':
                historyDispatch({ type: 'FIELD_DELETE', id: action.id });
                break;
            case 'SLOT_ASSIGN':
                historyDispatch({ type: 'SLOT_ASSIGN', slotId: action.slotId, fieldId: action.elementId, index: action.index });
                break;
            case 'SLOT_UNASSIGN':
                historyDispatch({ type: 'SLOT_UNASSIGN', slotId: action.slotId, fieldId: action.elementId });
                break;
            case 'SLOT_REORDER':
                historyDispatch({ type: 'SLOT_REORDER', slotId: action.slotId, fieldId: action.elementId, toIndex: action.toIndex });
                break;
            case 'SLOT_MOVE':
                historyDispatch({ type: 'SLOT_MOVE_FIELD', fieldId: action.elementId, fromSlotId: action.fromSlotId, toSlotId: action.toSlotId, toIndex: action.toIndex });
                break;
            case 'EDIT_ELEMENT':
                historyDispatch({ type: 'EDIT_FIELD', id: action.id });
                break;
            case 'CLOSE_EDIT_ELEMENT':
                historyDispatch({ type: 'CLOSE_EDIT_FIELD' });
                break;
            // Layout actions pass through directly
            case 'ELEMENT_ADD':
            case 'ELEMENT_REMOVE':
            case 'ELEMENT_MOVE':
            case 'ELEMENT_UPDATE':
            case 'REGION_UPDATE':
            case 'ROOT_UPDATE':
            case 'META_UPDATE':
            case 'SELECT':
            case 'DESELECT':
            case 'SET_SCHEMA':
            case 'TOGGLE_ADVANCED':
            case 'UNDO':
            case 'REDO':
            case 'SET_LAYOUT_TEMPLATE':
            case 'CLEAR_LAYOUT_TEMPLATE':
                historyDispatch(action);
                break;
        }
    }, [historyDispatch]);

    return (
        <FormDesignerStateContext.Provider value={exposedState}>
            <FormDesignerDispatchContext.Provider value={historyDispatch}>
                <ElementPlacerStateContext.Provider value={elementPlacerState}>
                    <ElementPlacerDispatchContext.Provider value={elementPlacerDispatch as (action: ElementPlacerAction) => void}>
                        <LayoutStateContext.Provider value={layoutState}>
                            <LayoutDispatchContext.Provider value={historyDispatch as any}>
                                {children}
                            </LayoutDispatchContext.Provider>
                        </LayoutStateContext.Provider>
                    </ElementPlacerDispatchContext.Provider>
                </ElementPlacerStateContext.Provider>
            </FormDesignerDispatchContext.Provider>
        </FormDesignerStateContext.Provider>
    );
}

export const SYSTEM_FIELD_NAMES = ["createdBy", "createdAt", "updatedBy", "updatedAt"];

export {
    FormDesignerProvider,
    useFormDesignerState,
    useFormDesignerDispatch,
};
