import type {
    IField,
    IFieldDocument,
    IFieldMultiple,
    IFieldTypeInformation,
    IFieldWidget,
    IForm,
    ILayoutRegion,
    ILayoutElement,
    ISchema,
} from 'herp-types';
import React, { useCallback, useContext } from 'react';
import { createContext as createSelectorContext, useContextSelector } from 'use-context-selector';
import { createTrackedSelector } from 'react-tracked';
import { produce } from 'immer';
import { isOfType, untrackDeep } from '../../../../utils/helper';
import {
    innerReducer as layoutInnerReducer,
    type ILayoutDesignerState,
    type ILayoutDesignerContextState,
    type LayoutDesignerAction,
    type ElementPath,
    type IHistoryState,
    NON_HISTORY_ACTIONS,
    MAX_HISTORY,
    LayoutStateContext,
    LayoutDispatchContext,
} from '../layouts/LayoutDesignerContext';

// ── Types ─────────────────────────────────────────────────────────────

export interface IFormDesignerFieldConfiguration<F extends IField = IField> {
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
    | { type: 'SLOT_UNASSIGN'; slotId: string; fieldId: string }
    | { type: 'SLOT_REORDER'; slotId: string; fieldId: string; toIndex: number }
    | { type: 'SLOT_MOVE_FIELD'; fieldId: string; fromSlotId: string; toSlotId: string; toIndex?: number }
    // Sub-layout operations
    | { type: 'SUB_LAYOUT_SET'; fieldHid: string; root: ILayoutRegion; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string }
    | { type: 'SUB_LAYOUT_UPDATE'; fieldHid: string; action: LayoutDesignerAction }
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

// Actions that don't push to undo history
const NON_HISTORY_FORM_ACTIONS = new Set<string>([
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED', 'UNDO', 'REDO',
    'EDIT_FIELD', 'CLOSE_EDIT_FIELD', 'SET_ACTIVE_SUB_LAYOUT',
    'SUB_LAYOUT_SELECT', 'SUB_LAYOUT_DESELECT',
]);

// Layout action types that should be delegated to innerReducer
const LAYOUT_ACTION_TYPES = new Set([
    'ELEMENT_ADD', 'ELEMENT_REMOVE', 'ELEMENT_MOVE', 'ELEMENT_UPDATE',
    'REGION_UPDATE', 'ROOT_UPDATE', 'META_UPDATE',
    'SELECT', 'DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED',
]);

// ── Layout slot extraction ────────────────────────────────────────────

/** Recursively collect all slot IDs from a layout region tree */
function collectSlotIds(region: ILayoutRegion): string[] {
    const ids: string[] = [];
    for (const el of region.elements ?? []) {
        if ('slot' in el) {
            ids.push(el.slot.id);
        } else if ('region' in el) {
            ids.push(...collectSlotIds(el.region));
        } else if ('tabs' in el) {
            for (const tab of el.tabs.props.tabs) {
                ids.push(...collectSlotIds(tab.region));
            }
        } else if ('collapse' in el) {
            ids.push(...collectSlotIds(el.collapse.props.region));
        } else if ('fieldset' in el) {
            ids.push(...collectSlotIds(el.fieldset.props.region));
        } else if ('fixToTop' in el) {
            ids.push(...collectSlotIds(el.fixToTop.props.region));
        }
    }
    return ids;
}

/**
 * Re-map slot assignments when layout changes.
 * Fields in matching slot IDs stay; unmatched fields go to the last slot.
 */
function remapSlotAssignments(
    oldAssignments: Record<string, string[]>,
    newRoot: ILayoutRegion,
): Record<string, string[]> {
    const newSlotIds = collectSlotIds(newRoot);
    if (newSlotIds.length === 0) return {};

    const lastSlotId = newSlotIds[newSlotIds.length - 1];
    const result: Record<string, string[]> = {};

    for (const [oldSlotId, fieldIds] of Object.entries(oldAssignments)) {
        if (newSlotIds.includes(oldSlotId)) {
            // Slot still exists — keep assignments
            result[oldSlotId] = [...(result[oldSlotId] ?? []), ...fieldIds];
        } else {
            // Slot gone — move fields to last slot
            result[lastSlotId] = [...(result[lastSlotId] ?? []), ...fieldIds];
        }
    }

    return result;
}

// ── Parent resolution (used at save time on cloned data) ─────────────

export function resolveElementWithParent(
    elements: IFormDesignerFieldConfiguration[],
    subSlotAssignments: Record<string, Record<string, string[]>>,
) {
    // First pass: resolve document/block fields (so their sub-fields are populated)
    for (const element of elements) {
        const elementHid = element.configuration._hid.toString();

        if (element.configuration.fieldType === 'document' || element.configuration.fieldType === 'block') {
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

    // Second pass: resolve multiple fields using subSlotAssignments as source of truth
    for (const element of elements) {
        if (element.configuration.fieldType === 'multiple') {
            const elementHid = element.configuration._hid.toString();
            // Use subSlotAssignments to find the items child (authoritative)
            const itemsSlot = subSlotAssignments[elementHid]?.['items'];
            const itemsId = itemsSlot?.[0];
            const itemsChild = itemsId
                ? elements.find(e => e.id === itemsId)
                : undefined;
            if (itemsChild) {
                (element.configuration as IFieldMultiple).items = itemsChild.configuration;
            }
        }
    }
}

// ── Inner Reducer ─────────────────────────────────────────────────────

export const formDesignerInnerReducer = (
    state: IFormDesignerState,
    action: FormDesignerAction,
): IFormDesignerState => {
    // Layout actions: compose via innerReducer on the layout slice
    // Block layout-mutating actions in template mode (only allow SELECT/DESELECT/TOGGLE_ADVANCED/SET_SCHEMA)
    const LAYOUT_READ_ONLY_ALLOWED = new Set(['DESELECT', 'SET_SCHEMA']);
    if (LAYOUT_ACTION_TYPES.has(action.type) && state.templateLayoutHid && !LAYOUT_READ_ONLY_ALLOWED.has(action.type)) {
        return state;
    }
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
                }

                // Clean up widgets for deleted field, track for API deletion
                for (const suffix of [':input', ':display']) {
                    const w = draft.widgets[`${action.id}${suffix}`];
                    if (w?._hid && w._hid.toString().match(/^FieldWidget\.[0-9a-f]{24}$/)) {
                        const wHid = w._hid.toString();
                        if (!draft.deletedWidgetHids.includes(wHid)) {
                            draft.deletedWidgetHids.push(wHid);
                        }
                    }
                    delete draft.widgets[`${action.id}${suffix}`];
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
                    templateLayoutHid: action.templateLayoutHid,
                    templateLayoutLabel: action.templateLayoutLabel,
                };
                break;
            }
            case 'SUB_LAYOUT_UPDATE': {
                const sub = draft.subLayouts[action.fieldHid];
                if (sub) {
                    // Block mutations when sub-layout uses a template
                    if (sub.templateLayoutHid) break;
                    const subLayoutState: ILayoutDesignerState = {
                        root: sub.root,
                        name: sub.meta.name,
                        label: sub.meta.label,
                        bundle: '',
                        _hid: sub.meta._hid,
                    };
                    const newSubState = layoutInnerReducer(subLayoutState, action.action);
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

                // For the 'items' slot (multiple fields): replace instead of append,
                // and remove the old child element since multiple can only have one items field
                if (action.slotId === 'items') {
                    const existing = draft.subSlotAssignments[action.fieldHid][action.slotId];
                    for (const oldId of existing) {
                        if (oldId !== action.fieldId) {
                            // Remove old items element from elements array
                            // Only remove from elements array — do NOT add to deletedFieldNames
                            // because items children are not root-level entity fields
                            draft.elements = draft.elements.filter(e => e.id !== oldId);
                        }
                    }
                    draft.subSlotAssignments[action.fieldHid][action.slotId] = [action.fieldId];
                } else {
                    const subArr = draft.subSlotAssignments[action.fieldHid][action.slotId];
                    const subIdx = action.index ?? subArr.length;
                    subArr.splice(subIdx, 0, action.fieldId);
                }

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
                const { entity: _e, layouts: _l, ...safeConfig } = action.formConfiguration as any;
                Object.assign(draft.formConfiguration, safeConfig);
                break;
            }

            // ── Widgets ───────────────────────────────────────────────
            case 'WIDGET_SET': {
                // Track old widget for deletion if it has a persisted HID
                const oldWidget = draft.widgets[action.key];
                if (oldWidget?._hid && oldWidget._hid.toString().match(/^FieldWidget\.[0-9a-f]{24}$/)) {
                    const oldHid = oldWidget._hid.toString();
                    if (!draft.deletedWidgetHids.includes(oldHid)) {
                        draft.deletedWidgetHids.push(oldHid);
                    }
                }
                draft.widgets[action.key] = action.widget;
                break;
            }
            case 'WIDGET_REMOVE': {
                const removedWidget = draft.widgets[action.key];
                if (removedWidget?._hid && removedWidget._hid.toString().match(/^FieldWidget\.[0-9a-f]{24}$/)) {
                    const removedHid = removedWidget._hid.toString();
                    if (!draft.deletedWidgetHids.includes(removedHid)) {
                        draft.deletedWidgetHids.push(removedHid);
                    }
                }
                delete draft.widgets[action.key];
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
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, action.root);
                draft.root = action.root;
                delete draft.selectedPath;
                delete draft.editFieldById;
                break;
            }
            case 'CLEAR_LAYOUT_TEMPLATE': {
                delete draft.templateLayoutHid;
                delete draft.templateLayoutLabel;
                const emptyRoot: ILayoutRegion = { id: 'root', layout: 'stack', elements: [] };
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, emptyRoot);
                draft.root = emptyRoot;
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
                draft.subSlotAssignments[action.fieldHid] = remapSlotAssignments(
                    draft.subSlotAssignments[action.fieldHid] ?? {},
                    action.root,
                );
                delete draft.selectedPath;
                break;
            }
            case 'CLEAR_SUB_LAYOUT_TEMPLATE': {
                const sub = draft.subLayouts[action.fieldHid];
                const emptyRoot: ILayoutRegion = { id: 'root', layout: 'stack', gap: 'sm', elements: [] };
                if (sub) {
                    delete sub.templateLayoutHid;
                    delete sub.templateLayoutLabel;
                    sub.root = emptyRoot;
                }
                draft.subSlotAssignments[action.fieldHid] = remapSlotAssignments(
                    draft.subSlotAssignments[action.fieldHid] ?? {},
                    emptyRoot,
                );
                delete draft.selectedPath;
                break;
            }
        }
    });
};

// ── History ───────────────────────────────────────────────────────────

export const formDesignerHistoryReducer = (
    historyState: IHistoryState<IFormDesignerState>,
    action: FormDesignerAction,
): IHistoryState<IFormDesignerState> => {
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
                    deletedWidgetHids: historyState.present.deletedWidgetHids,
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
                    deletedWidgetHids: historyState.present.deletedWidgetHids,
                },
                future: historyState.future.slice(1),
            };
        }
        default: {
            const newPresent = formDesignerInnerReducer(historyState.present, action);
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
    subLayouts?: Record<string, { root: ILayoutRegion; meta: { name: string; label: string; _hid?: string }; templateLayoutHid?: string; templateLayoutLabel?: string }>;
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

    return (
        <FormDesignerStateContext.Provider value={exposedState}>
            <FormDesignerDispatchContext.Provider value={historyDispatch}>
                <LayoutStateContext.Provider value={layoutState}>
                    <LayoutDispatchContext.Provider value={historyDispatch as any}>
                        {children}
                    </LayoutDispatchContext.Provider>
                </LayoutStateContext.Provider>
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
