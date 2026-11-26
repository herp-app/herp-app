import { produce } from "immer";
import { createCondition, createGroup, isFilterCondition, isFilterGroup, type FilterAction, type FilterGroup, type FilterNode, type FilterNodeId } from "./types";
import { buildStateFromIFilter } from "./filterWidgetConverter";
import type { FilterSchemaInfo } from "./useFilterSchema";
import { getDefaultOperatorForFieldType } from "./filterDefaults";

/**
 * @file Reducer of the filter widget state tree: add, change, move and remove conditions and
 * groups, and load a stored filter (its dot paths mapped back to the schema keys).
 */

/**
 * Find a node and its parent group by ID in the tree.
 */
function findNode(root: FilterGroup, nodeId: FilterNodeId): { node: FilterNode; parent: FilterGroup; index: number } | undefined {
    for (let i = 0; i < root.children.length; i++) {
        const child = root.children[i];
        if (child.id === nodeId) {
            return {node: child, parent: root, index: i};
        }
        if (isFilterGroup(child)) {
            const found = findNode(child, nodeId);
            if (found) return found;
        }
    }
    return undefined;
}

/**
 * Find a group by ID in the tree.
 */
function findGroup(root: FilterGroup, groupId: FilterNodeId): FilterGroup | undefined {
    if (root.id === groupId) return root;
    for (const child of root.children) {
        if (isFilterGroup(child)) {
            const found = findGroup(child, groupId);
            if (found) return found;
        }
    }
    return undefined;
}

export function createFilterWidgetReducer(schemaInfo: FilterSchemaInfo | undefined) {
    return (state: FilterGroup, action: FilterAction): FilterGroup => {
        return produce(state, (draft) => {
            switch (action.type) {
                case "ADD_CONDITION": {
                    const group = findGroup(draft, action.groupId);
                    if (group) {
                        group.children.push(createCondition());
                    }
                    break;
                }

                case "ADD_GROUP": {
                    const group = findGroup(draft, action.groupId);
                    if (group) {
                        group.children.push(createGroup(action.operator ?? "and"));
                    }
                    break;
                }

                case "REMOVE_NODE": {
                    const found = findNode(draft, action.nodeId);
                    if (found) {
                        found.parent.children.splice(found.index, 1);
                    }
                    break;
                }

                case "SET_FIELD": {
                    const found = findNode(draft, action.conditionId);
                    if (found && isFilterCondition(found.node)) {
                        const oldFieldPath = found.node.fieldPath;
                        found.node.fieldPath = action.fieldPath;

                        if (schemaInfo) {
                            const newOperators = schemaInfo.getOperatorsForField(action.fieldPath);

                            if (found.node.operator) {
                                const operatorStillValid = newOperators.some(op => op.key === found.node.operator);

                                if (operatorStillValid) {
                                    // Check if value field type is compatible
                                    const oldValueField = oldFieldPath ? schemaInfo.getValueField(oldFieldPath, found.node.operator!) : undefined;
                                    const newValueField = schemaInfo.getValueField(action.fieldPath, found.node.operator!);

                                    if (oldValueField?.fieldType !== newValueField?.fieldType) {
                                        found.node.value = undefined;
                                    }
                                } else {
                                    found.node.operator = null;
                                    found.node.value = undefined;
                                }
                            }

                            // Pre-select default operator on first pick (or after invalidation) when one is configured for the field type.
                            if (!found.node.operator) {
                                const fieldType = schemaInfo.fieldOptions.find(f => f.path === action.fieldPath)?.fieldType;
                                const defaultOp = getDefaultOperatorForFieldType(fieldType);
                                if (defaultOp && newOperators.some(op => op.key === defaultOp)) {
                                    found.node.operator = defaultOp;
                                }
                            }
                        }
                    }
                    break;
                }

                case "SET_OPERATOR": {
                    const found = findNode(draft, action.conditionId);
                    if (found && isFilterCondition(found.node)) {
                        const oldOperator = found.node.operator;
                        found.node.operator = action.operator;

                        if (schemaInfo && found.node.fieldPath) {
                            const newField = schemaInfo.getValueField(found.node.fieldPath, action.operator);

                            if (oldOperator) {
                                const oldField = schemaInfo.getValueField(found.node.fieldPath, oldOperator);
                                // Reset value if field type changes between operators
                                if (oldField?.fieldType !== newField?.fieldType) {
                                    found.node.value = newField?.defaultValue ?? undefined;
                                }
                            } else {
                                // No previous operator -- use default value from schema
                                found.node.value = newField?.defaultValue ?? undefined;
                            }
                        }
                    }
                    break;
                }

                case "SET_VALUE": {
                    const found = findNode(draft, action.conditionId);
                    if (found && isFilterCondition(found.node)) {
                        found.node.value = action.value;
                    }
                    break;
                }

                case "SET_GROUP_OPERATOR": {
                    const group = findGroup(draft, action.groupId);
                    if (group) {
                        group.operator = action.operator;
                    }
                    break;
                }

                case "MOVE_NODE": {
                    const found = findNode(draft, action.nodeId);
                    const targetGroup = findGroup(draft, action.toGroupId);
                    if (found && targetGroup) {
                        // Remove from source
                        found.parent.children.splice(found.index, 1);

                        // Adjust index if moving within the same group and source was before target
                        let targetIndex = action.toIndex;
                        if (found.parent.id === targetGroup.id && found.index < targetIndex) {
                            targetIndex--;
                        }

                        // Insert at target
                        targetGroup.children.splice(targetIndex, 0, found.node);
                    }
                    break;
                }

                case "LOAD_FILTER": {
                    const newState = buildStateFromIFilter(action.filter, schemaInfo?.schemaPathOf);
                    draft.id = newState.id;
                    draft.operator = newState.operator;
                    draft.children = newState.children;
                    break;
                }
            }
        });
    };
}
