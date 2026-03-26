import type {
    IField,
    IFieldDocument,
    IFieldMultiple,
    IFieldWidget,
    ILayoutRegion,
} from 'herp-types';
import { produce } from 'immer';
import {
    innerReducer as layoutInnerReducer,
    getByPath,
    type ILayoutDesignerState,
    type LayoutDesignerAction,
    type ElementPath,
    type IHistoryState,
    MAX_HISTORY,
} from '../layouts/LayoutDesignerContext';
import type { IFormDesignerFieldConfiguration, IFormDesignerState, FormDesignerAction } from './FormDesignerContext';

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

/**
 * If a layout action renames a slot, return [oldId, newId].
 * Works by reading the old element at the action's path and comparing slot IDs.
 */
function detectSlotRename(
    root: ILayoutRegion,
    action: LayoutDesignerAction,
): [string, string] | null {
    if (action.type !== 'ELEMENT_UPDATE') return null;
    if (!('slot' in action.element)) return null;
    const newSlotId = (action.element as any).slot.id as string;
    const oldElement = getByPath({ root }, action.path);
    if (!oldElement || !('slot' in oldElement)) return null;
    const oldSlotId = (oldElement as any).slot.id as string;
    if (oldSlotId === newSlotId) return null;
    return [oldSlotId, newSlotId];
}

// ── Recursive field helpers ───────────────────────────────────────────

/**
 * Collect the ID of a field and all its descendants (unlimited depth).
 * Matches children by both element ID and HID against the `parent` property.
 */
function collectDescendantIds(draft: IFormDesignerState, rootId: string): Set<string> {
    const ids = new Set<string>();
    const queue = [rootId];
    while (queue.length > 0) {
        const id = queue.pop()!;
        if (ids.has(id)) continue;
        ids.add(id);
        const elem = draft.elements.find(e => e.id === id);
        if (!elem) continue;
        const hid = elem.configuration._hid.toString();
        // Find children: elements whose parent is this element's ID or HID
        for (const child of draft.elements) {
            if (child.parent === id || child.parent === hid) {
                queue.push(child.id);
            }
        }
        // Also find children via subSlotAssignments (e.g. multiple field items)
        const subSlots = draft.subSlotAssignments[hid];
        if (subSlots) {
            for (const fieldIds of Object.values(subSlots)) {
                for (const childId of fieldIds) {
                    queue.push(childId);
                }
            }
        }
    }
    return ids;
}

/**
 * Recursively clear sub-slot assignments for a field and all its descendants.
 * Called when a field is unassigned from the main layout (but not deleted).
 */
function clearSubSlotAssignmentsRecursive(draft: IFormDesignerState, fieldId: string) {
    const elem = draft.elements.find(e => e.id === fieldId);
    if (!elem) return;
    const hid = elem.configuration._hid.toString();
    const subSlots = draft.subSlotAssignments[hid];
    if (subSlots) {
        // Recurse into children before clearing
        for (const fieldIds of Object.values(subSlots)) {
            for (const childId of fieldIds) {
                clearSubSlotAssignmentsRecursive(draft, childId);
            }
        }
        delete draft.subSlotAssignments[hid];
    }
    // Also recurse into children matched by parent property
    for (const child of draft.elements) {
        if (child.parent === fieldId || child.parent === hid) {
            clearSubSlotAssignmentsRecursive(draft, child.id);
        }
    }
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
                // Build a lookup of existing keys by field HID to preserve custom keys from config
                const existingFields = (element.configuration as IFieldDocument).fields ?? {};
                const hidToKey = new Map<string, string>();
                for (const [key, value] of Object.entries(existingFields)) {
                    const hid = typeof value === 'object' && value && '_hid' in value
                        ? (value as any)._hid.toString()
                        : typeof value === 'string' ? value : null;
                    if (hid) hidToKey.set(hid, key);
                }

                const fields: IFieldDocument['fields'] = {};
                for (const subField of allChildrenFields) {
                    const subHid = subField.configuration._hid.toString();
                    // Use existing custom key if the field was already present, otherwise use field name
                    const key = hidToKey.get(subHid) ?? subField.configuration.name;
                    fields[key] = subField.configuration;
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
    const LAYOUT_READ_ONLY_ALLOWED = new Set(['DESELECT', 'SET_SCHEMA', 'TOGGLE_ADVANCED']);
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

        // Detect renamed slots and migrate slotAssignments
        let slotAssignments = state.slotAssignments;
        const rename = detectSlotRename(state.root, layoutAction);
        if (rename && slotAssignments[rename[0]]) {
            slotAssignments = { ...slotAssignments };
            slotAssignments[rename[1]] = slotAssignments[rename[0]];
            delete slotAssignments[rename[0]];
        }

        return {
            ...state,
            root: newLayoutState.root,
            slotAssignments,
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
                // Collect all IDs to delete (the field + all descendants recursively)
                const idsToDelete = collectDescendantIds(draft, action.id);

                for (const id of idsToDelete) {
                    const elem = draft.elements.find(e => e.id === id);

                    // Track deleted field name for entity update
                    if (elem && !elem.isNew) {
                        draft.deletedFieldNames.push(elem.configuration.name);
                    }

                    // Remove from slot assignments
                    for (const fieldIds of Object.values(draft.slotAssignments)) {
                        const idx = fieldIds.indexOf(id);
                        if (idx >= 0) fieldIds.splice(idx, 1);
                    }

                    // Remove from sub-slot assignments + clean up owned sub-slot entries
                    for (const [parentHid, subAssignments] of Object.entries(draft.subSlotAssignments)) {
                        for (const fieldIds of Object.values(subAssignments)) {
                            const idx = fieldIds.indexOf(id);
                            if (idx >= 0) fieldIds.splice(idx, 1);
                        }
                    }
                    // Remove sub-slot assignments owned by this field (it's a document/block/multiple parent)
                    if (elem) {
                        const hid = elem.configuration._hid.toString();
                        delete draft.subSlotAssignments[hid];
                    }

                    // Clean up widgets, track for API deletion
                    for (const suffix of [':input', ':display']) {
                        const w = draft.widgets[`${id}${suffix}`];
                        if (w?._hid && w._hid.toString().match(/^FieldWidget\.[0-9a-f]{24}$/)) {
                            const wHid = w._hid.toString();
                            if (!draft.deletedWidgetHids.includes(wHid)) {
                                draft.deletedWidgetHids.push(wHid);
                            }
                        }
                        delete draft.widgets[`${id}${suffix}`];
                    }

                    // Close edit sidebar if this field was being edited
                    if (draft.editFieldById === id) {
                        delete draft.editFieldById;
                    }
                }

                // Remove all collected elements
                draft.elements = draft.elements.filter(e => !idsToDelete.has(e.id));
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
                // When removing from layout (not moving), clear children's sub-slot assignments
                if (action.clearSubSlots) {
                    clearSubSlotAssignmentsRecursive(draft, action.fieldId);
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
                    layoutMode: action.layoutMode,
                };
                break;
            }
            case 'SUB_LAYOUT_SET_MODE': {
                const sub = draft.subLayouts[action.fieldHid];
                if (sub) {
                    sub.layoutMode = action.layoutMode;
                    // Switching to stack → reset to one-column layout so fields render stacked
                    if (action.layoutMode === 'stack') {
                        const stackRoot: ILayoutRegion = {
                            id: 'root',
                            layout: 'stack',
                            gap: 'md',
                            elements: [{ slot: { id: 'main' } }],
                        };
                        const oldSlotIds = collectSlotIds(sub.root);
                        sub.root = stackRoot;
                        sub.templateLayoutHid = 'Layout.70866b7a6a08f4edbfecbce8';
                        sub.templateLayoutLabel = 'One Column';
                        // Merge all existing slot assignments into the single 'main' slot
                        const subSlots = draft.subSlotAssignments[action.fieldHid];
                        if (subSlots) {
                            const allFieldIds: string[] = [];
                            for (const slotId of oldSlotIds) {
                                if (subSlots[slotId]) {
                                    allFieldIds.push(...subSlots[slotId]);
                                }
                            }
                            draft.subSlotAssignments[action.fieldHid] = { main: allFieldIds };
                        }

                        // Remove layout from defaultInputWidget — stacked doesn't need it
                        const elem = draft.elements.find(e => e.configuration._hid.toString() === action.fieldHid);
                        if (elem) {
                            const widget = elem.configuration.defaultInputWidget;
                            if (typeof widget === 'object' && widget?.configuration) {
                                delete (widget.configuration as Record<string, any>).layout;
                            }
                            const widgetKey = `${elem.id}:input`;
                            const w = draft.widgets[widgetKey];
                            if (w?.configuration) {
                                delete (w.configuration as Record<string, any>).layout;
                            }
                        }
                    }
                }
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
                    // Detect renamed slots and migrate subSlotAssignments before applying update
                    const subRename = detectSlotRename(sub.root, action.action);
                    if (subRename) {
                        const subSlots = draft.subSlotAssignments[action.fieldHid];
                        if (subSlots?.[subRename[0]]) {
                            subSlots[subRename[1]] = subSlots[subRename[0]];
                            delete subSlots[subRename[0]];
                        }
                    }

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
                // Clear _hid so save creates a new layout (POST) instead of updating the template (PUT)
                delete draft.layoutMeta._hid;
                // Switch bundle from system to the form's bundle
                draft.layoutMeta.bundle = draft.formConfiguration.bundle;
                // Derive name/label from the form
                const formName = draft.formConfiguration.name ?? '';
                draft.layoutMeta.name = `${formName}Form`;
                draft.layoutMeta.label = `${draft.formConfiguration.label ?? formName} Form`;
                const customRoot: ILayoutRegion = { id: 'root', layout: 'stack', elements: [{ slot: { id: 'main' } }] };
                draft.slotAssignments = remapSlotAssignments(draft.slotAssignments, customRoot);
                draft.root = customRoot;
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
                const customRoot: ILayoutRegion = { id: 'root', layout: 'stack', gap: 'sm', elements: [{ slot: { id: 'main' } }] };
                if (sub) {
                    delete sub.templateLayoutHid;
                    delete sub.templateLayoutLabel;
                    // Clear _hid so save creates a new layout (POST) instead of updating the template (PUT)
                    delete sub.meta._hid;
                    // Derive name/label from the field
                    const fieldElem = draft.elements.find(e => e.configuration._hid.toString() === action.fieldHid);
                    if (fieldElem) {
                        sub.meta.name = `${fieldElem.configuration.name}Layout`;
                        sub.meta.label = `${fieldElem.configuration.label ?? fieldElem.configuration.name} Layout`;
                    }
                    sub.root = customRoot;
                }
                draft.subSlotAssignments[action.fieldHid] = remapSlotAssignments(
                    draft.subSlotAssignments[action.fieldHid] ?? {},
                    customRoot,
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
