import type {
    IField,
    IFieldDocument,
    IFieldTypeInformation,
    IForm,
    ILayout2Region,
    ILayout2Element,
    ISchema,
} from 'herp-types';
import React, { useCallback, useContext } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { produce } from 'immer';
import { isOfType, untrackDeep } from '../../../../utils/helper';
import {
    innerReducer as layout2InnerReducer,
    type ILayoutDesigner2State,
    type ILayoutDesigner2ContextState,
    type LayoutDesigner2Action,
    type ElementPath,
    type IHistoryState,
    NON_HISTORY_ACTIONS,
    MAX_HISTORY,
    Layout2StateContext,
    Layout2DispatchContext,
} from '../layouts2/LayoutDesigner2Context';

// ── Types ─────────────────────────────────────────────────────────────

export interface IFormDesignerFieldConfiguration<F extends IField = IField> {
    configuration: F;
    id: string;
    isNew?: boolean;
    isReused?: boolean;
    parent: string;
}

export interface IFormDesigner2State {
    // Layout2 tree (main form)
    root: ILayout2Region;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };

    // Sub-layouts for document/block fields (keyed by field HID)
    subLayouts: Record<string, {
        root: ILayout2Region;
        meta: { name: string; label: string; _hid?: string };
        templateLayoutHid?: string;
        templateLayoutLabel?: string;
    }>;

    // Fields
    elements: IFormDesignerFieldConfiguration[];
    slotAssignments: Record<string, string[]>;           // slotId -> ordered field ids
    subSlotAssignments: Record<string, Record<string, string[]>>; // fieldHid -> { slotId -> ordered fieldIds }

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

export type FormDesigner2Action =
    // Layout2 actions (delegated to innerReducer)
    | LayoutDesigner2Action
    // Field operations
    | { type: 'FIELD_SET'; field: IFormDesignerFieldConfiguration }
    | { type: 'FIELD_CONFIG_UPDATE'; id: string; configuration: Partial<IField> }
    | { type: 'FIELD_DELETE'; id: string }
    // Slot operations
    | { type: 'SLOT_ASSIGN'; slotId: string; fieldId: string; index?: number }
    | { type: 'SLOT_UNASSIGN'; slotId: string; fieldId: string }
    | { type: 'SLOT_REORDER'; slotId: string; fieldId: string; toIndex: number }
    | { type: 'SLOT_MOVE_FIELD'; fieldId: string; fromSlotId: string; toSlotId: string; toIndex?: number }
    // Sub-layout operations
    | { type: 'SUB_LAYOUT_SET'; fieldHid: string; root: ILayout2Region; meta: { name: string; label: string; _hid?: string } }
    | { type: 'SUB_LAYOUT_UPDATE'; fieldHid: string; action: LayoutDesigner2Action }
    | { type: 'SUB_SLOT_ASSIGN'; fieldHid: string; slotId: string; fieldId: string; index?: number }
    | { type: 'SUB_SLOT_UNASSIGN'; fieldHid: string; slotId: string; fieldId: string }
    // Form config
    | { type: 'FORM_CONFIGURATION_SET'; formConfiguration: Partial<IForm> }
    // Template
    | { type: 'SET_LAYOUT_TEMPLATE'; templateLayoutHid: string; root: ILayout2Region; label?: string }
    | { type: 'CLEAR_LAYOUT_TEMPLATE' }
    // Sub-layout template
    | { type: 'SET_SUB_LAYOUT_TEMPLATE'; fieldHid: string; templateLayoutHid: string; root: ILayout2Region; label?: string }
    | { type: 'CLEAR_SUB_LAYOUT_TEMPLATE'; fieldHid: string }
    // Sub-layout selection (non-history)
    | { type: 'SUB_LAYOUT_SELECT'; fieldHid: string; path: ElementPath }
    | { type: 'SUB_LAYOUT_DESELECT' }
    // UI (non-history)
    | { type: 'EDIT_FIELD'; id: string }
    | { type: 'CLOSE_EDIT_FIELD' }
    | { type: 'SET_ACTIVE_SUB_LAYOUT'; fieldHid?: string };

// Actions that don't push to undo history
const NON_HISTORY_FORM_ACTIONS = new Set<string>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'UNDO', 'REDO',
    'EDIT_FIELD', 'CLOSE_EDIT_FIELD', 'SET_ACTIVE_SUB_LAYOUT',
    'SUB_LAYOUT_SELECT', 'SUB_LAYOUT_DESELECT',
]);

// Layout2 action types that should be delegated to innerReducer
const LAYOUT2_ACTION_TYPES = new Set([
    'ELEMENT_ADD', 'ELEMENT_REMOVE', 'ELEMENT_MOVE', 'ELEMENT_UPDATE',
    'REGION_UPDATE', 'ROOT_UPDATE', 'META_UPDATE',
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED',
]);

// ── Parent resolution (from old FormDesignerContext) ──────────────────

function resolveElementWithParent(elements: IFormDesignerFieldConfiguration[]) {
    for (const element of elements) {
        if (isOfType<IFieldDocument>(element.configuration, 'fieldType', 'document')) {
            const elementHid = element.configuration._hid.toString();
            const allChildrenFields = elements.filter(
                elem => elem.parent === element.id || elem.parent === elementHid
            );
            if (allChildrenFields.length > 0) {
                const fields: IFieldDocument['fields'] = {};
                for (const subField of allChildrenFields) {
                    fields[subField.configuration.name] = subField.configuration;
                }
                element.configuration.fields = fields;
            }
        }
    }
}

// ── Inner Reducer ─────────────────────────────────────────────────────

export const formDesigner2InnerReducer = (
    state: IFormDesigner2State,
    action: FormDesigner2Action,
): IFormDesigner2State => {
    // Layout2 actions: compose via innerReducer on the layout2 slice
    // Block layout-mutating actions in template mode (only allow SELECT/DESELECT/TOGGLE_ADVANCED/SET_SCHEMA)
    const LAYOUT2_READ_ONLY_ALLOWED = new Set(['DESELECT', 'SET_SCHEMA']);
    if (LAYOUT2_ACTION_TYPES.has(action.type) && state.templateLayoutHid && !LAYOUT2_READ_ONLY_ALLOWED.has(action.type)) {
        return state;
    }
    if (LAYOUT2_ACTION_TYPES.has(action.type)) {
        const layout2Action = action as LayoutDesigner2Action;
        const layout2State: ILayoutDesigner2State = {
            root: state.root,
            name: state.layoutMeta.name,
            label: state.layoutMeta.label,
            bundle: state.layoutMeta.bundle,
            template: state.layoutMeta.template,
            _hid: state.layoutMeta._hid,
            layoutSchema: state.layoutSchema,
            selectedPath: state.selectedPath,
            advancedMode: state.advancedMode,
        };

        const newLayout2State = layout2InnerReducer(layout2State, layout2Action);
        if (newLayout2State === layout2State) return state;

        return {
            ...state,
            root: newLayout2State.root,
            layoutMeta: {
                name: newLayout2State.name,
                label: newLayout2State.label,
                bundle: newLayout2State.bundle,
                template: newLayout2State.template,
                _hid: newLayout2State._hid,
            },
            layoutSchema: newLayout2State.layoutSchema,
            selectedPath: newLayout2State.selectedPath,
            advancedMode: newLayout2State.advancedMode,
            // SELECT clears editFieldById + activeSubLayout for mutual exclusivity
            ...(action.type === 'SELECT' ? { editFieldById: undefined, activeSubLayout: undefined } : {}),
            // DESELECT clears activeSubLayout
            ...(action.type === 'DESELECT' ? { activeSubLayout: undefined } : {}),
        };
    }

    return produce(state, draft => {
        switch (action.type) {
            // ── Field operations ──────────────────────────────────────
            case 'FIELD_SET': {
                const idx = draft.elements.findIndex(e => e.id === action.field.id);
                if (idx >= 0) {
                    draft.elements[idx] = action.field;
                } else {
                    draft.elements.push(action.field);
                }
                resolveElementWithParent(draft.elements);
                break;
            }
            case 'FIELD_CONFIG_UPDATE': {
                const elem = draft.elements.find(e => e.id === action.id);
                if (elem) {
                    elem.configuration = {
                        ...elem.configuration,
                        ...action.configuration,
                        _hid: elem.configuration._hid,
                    };
                    resolveElementWithParent(draft.elements);
                }
                break;
            }
            case 'FIELD_DELETE': {
                const deleteIdx = draft.elements.findIndex(e => e.id === action.id);
                if (deleteIdx >= 0) {
                    const toDelete = draft.elements[deleteIdx];

                    // Track deleted field name for entity update
                    if (!toDelete.isNew) {
                        draft.deletedFieldNames.push(toDelete.configuration.name);
                    }

                    // Remove from parent document's fields
                    if (toDelete.parent) {
                        const parentElem = draft.elements.find(
                            e => e.id === toDelete.parent || e.configuration._hid.toString() === toDelete.parent
                        );
                        if (parentElem && isOfType<IFieldDocument>(parentElem.configuration, 'fieldType', 'document')) {
                            const { [toDelete.configuration.name]: _, ...remaining } = parentElem.configuration.fields || {};
                            parentElem.configuration.fields = remaining;
                        }
                    }

                    // Remove from slot assignments
                    for (const fieldIds of Object.values(draft.slotAssignments)) {
                        const idx = fieldIds.indexOf(action.id);
                        if (idx >= 0) fieldIds.splice(idx, 1);
                    }

                    // Remove from sub-slot assignments
                    for (const subAssignments of Object.values(draft.subSlotAssignments)) {
                        for (const fieldIds of Object.values(subAssignments)) {
                            const idx = fieldIds.indexOf(action.id);
                            if (idx >= 0) fieldIds.splice(idx, 1);
                        }
                    }

                    // Remove element and children
                    draft.elements = draft.elements.filter(
                        e => e.id !== action.id && e.parent !== toDelete.id
                    );
                    resolveElementWithParent(draft.elements);
                }

                // Close edit sidebar if deleted field was being edited
                if (draft.editFieldById === action.id) {
                    delete draft.editFieldById;
                }
                break;
            }

            // ── Slot operations ───────────────────────────────────────
            case 'SLOT_ASSIGN': {
                // Remove from any existing slot first
                for (const [slotId, fieldIds] of Object.entries(draft.slotAssignments)) {
                    const idx = fieldIds.indexOf(action.fieldId);
                    if (idx >= 0) fieldIds.splice(idx, 1);
                }
                if (!draft.slotAssignments[action.slotId]) {
                    draft.slotAssignments[action.slotId] = [];
                }
                const arr = draft.slotAssignments[action.slotId];
                const insertIdx = action.index ?? arr.length;
                arr.splice(insertIdx, 0, action.fieldId);
                break;
            }
            case 'SLOT_UNASSIGN': {
                const arr = draft.slotAssignments[action.slotId];
                if (arr) {
                    const idx = arr.indexOf(action.fieldId);
                    if (idx >= 0) arr.splice(idx, 1);
                }
                break;
            }
            case 'SLOT_REORDER': {
                const arr = draft.slotAssignments[action.slotId];
                if (arr) {
                    const fromIdx = arr.indexOf(action.fieldId);
                    if (fromIdx >= 0) {
                        arr.splice(fromIdx, 1);
                        const toIdx = Math.min(action.toIndex, arr.length);
                        arr.splice(toIdx, 0, action.fieldId);
                    }
                }
                break;
            }
            case 'SLOT_MOVE_FIELD': {
                // Remove from source slot
                const fromArr = draft.slotAssignments[action.fromSlotId];
                if (fromArr) {
                    const idx = fromArr.indexOf(action.fieldId);
                    if (idx >= 0) fromArr.splice(idx, 1);
                }
                // Add to target slot
                if (!draft.slotAssignments[action.toSlotId]) {
                    draft.slotAssignments[action.toSlotId] = [];
                }
                const toArr = draft.slotAssignments[action.toSlotId];
                const insertIdx = action.toIndex ?? toArr.length;
                toArr.splice(insertIdx, 0, action.fieldId);
                break;
            }

            // ── Sub-layout operations ─────────────────────────────────
            case 'SUB_LAYOUT_SET': {
                draft.subLayouts[action.fieldHid] = {
                    root: action.root,
                    meta: action.meta,
                };
                break;
            }
            case 'SUB_LAYOUT_UPDATE': {
                const sub = draft.subLayouts[action.fieldHid];
                if (sub) {
                    // Block mutations when sub-layout uses a template
                    if (sub.templateLayoutHid) break;
                    const subLayout2State: ILayoutDesigner2State = {
                        root: sub.root,
                        name: sub.meta.name,
                        label: sub.meta.label,
                        bundle: '',
                        _hid: sub.meta._hid,
                    };
                    const newSubState = layout2InnerReducer(subLayout2State, action.action);
                    sub.root = newSubState.root;
                }
                break;
            }
            case 'SUB_SLOT_ASSIGN': {
                if (!draft.subSlotAssignments[action.fieldHid]) {
                    draft.subSlotAssignments[action.fieldHid] = {};
                }
                if (!draft.subSlotAssignments[action.fieldHid][action.slotId]) {
                    draft.subSlotAssignments[action.fieldHid][action.slotId] = [];
                }
                const subArr = draft.subSlotAssignments[action.fieldHid][action.slotId];
                const subIdx = action.index ?? subArr.length;
                subArr.splice(subIdx, 0, action.fieldId);
                break;
            }
            case 'SUB_SLOT_UNASSIGN': {
                const subArr = draft.subSlotAssignments[action.fieldHid]?.[action.slotId];
                if (subArr) {
                    const idx = subArr.indexOf(action.fieldId);
                    if (idx >= 0) subArr.splice(idx, 1);
                }
                break;
            }

            // ── Form config ───────────────────────────────────────────
            case 'FORM_CONFIGURATION_SET': {
                const { entity: _e, layouts: _l, layouts2: _l2, ...safeConfig } = action.formConfiguration as any;
                Object.assign(draft.formConfiguration, safeConfig);
                break;
            }

            // ── UI ────────────────────────────────────────────────────
            case 'EDIT_FIELD': {
                draft.editFieldById = action.id;
                // Clear layout selection for mutual exclusivity
                delete draft.selectedPath;
                break;
            }
            case 'CLOSE_EDIT_FIELD': {
                delete draft.editFieldById;
                break;
            }
            case 'SET_ACTIVE_SUB_LAYOUT': {
                draft.activeSubLayout = action.fieldHid;
                break;
            }
            case 'SUB_LAYOUT_SELECT': {
                draft.activeSubLayout = action.fieldHid;
                draft.selectedPath = action.path;
                delete draft.editFieldById;
                break;
            }
            case 'SUB_LAYOUT_DESELECT': {
                delete draft.selectedPath;
                break;
            }

            // ── Template ──────────────────────────────────────────────
            case 'SET_LAYOUT_TEMPLATE': {
                draft.templateLayoutHid = action.templateLayoutHid;
                draft.templateLayoutLabel = action.label;
                draft.root = action.root;
                draft.slotAssignments = {};
                delete draft.selectedPath;
                delete draft.editFieldById;
                break;
            }
            case 'CLEAR_LAYOUT_TEMPLATE': {
                delete draft.templateLayoutHid;
                delete draft.templateLayoutLabel;
                draft.root = { id: 'root', layout: 'stack', elements: [] };
                draft.slotAssignments = {};
                delete draft.selectedPath;
                delete draft.editFieldById;
                break;
            }

            // ── Sub-layout template ──────────────────────────────────
            case 'SET_SUB_LAYOUT_TEMPLATE': {
                const sub = draft.subLayouts[action.fieldHid];
                if (sub) {
                    sub.templateLayoutHid = action.templateLayoutHid;
                    sub.templateLayoutLabel = action.label;
                    sub.root = action.root;
                }
                // Clear sub-slot assignments for this sub-layout
                draft.subSlotAssignments[action.fieldHid] = {};
                delete draft.selectedPath;
                break;
            }
            case 'CLEAR_SUB_LAYOUT_TEMPLATE': {
                const sub = draft.subLayouts[action.fieldHid];
                if (sub) {
                    delete sub.templateLayoutHid;
                    delete sub.templateLayoutLabel;
                    sub.root = { id: 'root', layout: 'stack', gap: 'sm', elements: [] };
                }
                draft.subSlotAssignments[action.fieldHid] = {};
                delete draft.selectedPath;
                break;
            }
        }
    });
};

// ── History ───────────────────────────────────────────────────────────

export const formDesigner2HistoryReducer = (
    historyState: IHistoryState<IFormDesigner2State>,
    action: FormDesigner2Action,
): IHistoryState<IFormDesigner2State> => {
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
                    editFieldById: historyState.present.editFieldById,
                    layoutSchema: historyState.present.layoutSchema,
                    advancedMode: historyState.present.advancedMode,
                    activeSubLayout: historyState.present.activeSubLayout,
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
                    editFieldById: historyState.present.editFieldById,
                    layoutSchema: historyState.present.layoutSchema,
                    advancedMode: historyState.present.advancedMode,
                    activeSubLayout: historyState.present.activeSubLayout,
                },
                future: historyState.future.slice(1),
            };
        }
        default: {
            const newPresent = formDesigner2InnerReducer(historyState.present, action);
            if (newPresent === historyState.present) return historyState;

            if (NON_HISTORY_FORM_ACTIONS.has(action.type)) {
                return { ...historyState, present: newPresent };
            }

            const newPast = [...historyState.past, historyState.present].slice(-MAX_HISTORY);
            return { past: newPast, present: newPresent, future: [] };
        }
    }
};

// ── Contexts ──────────────────────────────────────────────────────────

export interface IFormDesigner2ContextState extends IFormDesigner2State {
    canUndo: boolean;
    canRedo: boolean;
}

const defaultState: IFormDesigner2ContextState = {
    root: { id: 'root', layout: 'stack', elements: [] },
    layoutMeta: { name: '', label: '', bundle: '' },
    subLayouts: {},
    elements: [],
    slotAssignments: {},
    subSlotAssignments: {},
    formConfiguration: {} as IForm,
    fieldTypes: [],
    deletedFieldNames: [],
    canUndo: false,
    canRedo: false,
};

export const FormDesigner2StateContext = createSelectorContext<IFormDesigner2ContextState>(defaultState);
export const FormDesigner2DispatchContext = React.createContext<(action: FormDesigner2Action) => void>(() => {});

// Tracked state hook — proxy-based, only re-renders when accessed properties change
const useFormDesigner2Selector = <S,>(selector: (state: IFormDesigner2ContextState) => S): S =>
    useContextSelector(FormDesigner2StateContext, selector);

const useFormDesigner2State = createTrackedSelector(useFormDesigner2Selector);

const useFormDesigner2Dispatch = () => {
    const dispatch = useContext(FormDesigner2DispatchContext);
    return useCallback((action: FormDesigner2Action) => {
        dispatch(untrackDeep(action));
    }, [dispatch]);
};

// ── Helper: extract layout2 view for bridging ─────────────────────────

function extractLayout2View(state: IFormDesigner2ContextState): ILayoutDesigner2ContextState {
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

function FormDesigner2Provider({ children, ...props }: {
    children: React.ReactNode;
    root: ILayout2Region;
    layoutMeta: { name: string; label: string; bundle: string; _hid?: string; template?: boolean };
    subLayouts?: Record<string, { root: ILayout2Region; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string }>;
    elements: IFormDesignerFieldConfiguration[];
    slotAssignments: Record<string, string[]>;
    subSlotAssignments?: Record<string, Record<string, string[]>>;
    formConfiguration: IForm;
    fieldTypes: IFieldTypeInformation[];
    layoutSchema?: ISchema;
    templateLayoutHid?: string;
    templateLayoutLabel?: string;
}) {
    const initialInner: IFormDesigner2State = {
        root: props.root,
        layoutMeta: props.layoutMeta,
        subLayouts: props.subLayouts ?? {},
        elements: props.elements,
        slotAssignments: props.slotAssignments,
        subSlotAssignments: props.subSlotAssignments ?? {},
        formConfiguration: props.formConfiguration,
        fieldTypes: props.fieldTypes,
        deletedFieldNames: [],
        layoutSchema: props.layoutSchema,
        templateLayoutHid: props.templateLayoutHid,
        templateLayoutLabel: props.templateLayoutLabel,
    };

    const initialHistory: IHistoryState<IFormDesigner2State> = {
        past: [],
        present: initialInner,
        future: [],
    };

    const [historyState, historyDispatch] = React.useReducer(formDesigner2HistoryReducer, initialHistory);

    const exposedState: IFormDesigner2ContextState = {
        ...historyState.present,
        canUndo: historyState.past.length > 0,
        canRedo: historyState.future.length > 0,
    };

    // Bridge layout2 contexts so all layout2 components work unchanged
    const layout2State = extractLayout2View(exposedState);

    return (
        <FormDesigner2StateContext.Provider value={exposedState}>
            <FormDesigner2DispatchContext.Provider value={historyDispatch}>
                <Layout2StateContext.Provider value={layout2State}>
                    <Layout2DispatchContext.Provider value={historyDispatch as any}>
                        {children}
                    </Layout2DispatchContext.Provider>
                </Layout2StateContext.Provider>
            </FormDesigner2DispatchContext.Provider>
        </FormDesigner2StateContext.Provider>
    );
}

export {
    FormDesigner2Provider,
    useFormDesigner2State,
    useFormDesigner2Dispatch,
};
