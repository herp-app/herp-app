import type { IFilter } from "herp-types";
import { randomUuid } from "herp-types/utils";

export type FilterNodeId = string;

export interface FilterCondition {
    id: FilterNodeId;
    type: "condition";
    fieldPath: string | null;
    operator: string | null;
    value: unknown;
}

export interface FilterGroup {
    id: FilterNodeId;
    type: "group";
    operator: "and" | "or";
    children: Array<FilterCondition | FilterGroup>;
}

export type FilterNode = FilterCondition | FilterGroup;

export function isFilterGroup(node: FilterNode): node is FilterGroup {
    return node.type === "group";
}

export function isFilterCondition(node: FilterNode): node is FilterCondition {
    return node.type === "condition";
}

export function createCondition(partial?: Partial<FilterCondition>): FilterCondition {
    return {
        id: randomUuid(),
        type: "condition",
        fieldPath: null,
        operator: null,
        value: undefined,
        ...partial,
    };
}

export function createGroup(operator: "and" | "or" = "and", children?: FilterNode[]): FilterGroup {
    return {
        id: randomUuid(),
        type: "group",
        operator,
        children: children ?? [createCondition()],
    };
}

// Reducer actions
export type FilterAction =
    | { type: "ADD_CONDITION"; groupId: FilterNodeId }
    | { type: "ADD_GROUP"; groupId: FilterNodeId; operator?: "and" | "or" }
    | { type: "REMOVE_NODE"; nodeId: FilterNodeId }
    | { type: "SET_FIELD"; conditionId: FilterNodeId; fieldPath: string }
    | { type: "SET_OPERATOR"; conditionId: FilterNodeId; operator: string }
    | { type: "SET_VALUE"; conditionId: FilterNodeId; value: unknown }
    | { type: "SET_GROUP_OPERATOR"; groupId: FilterNodeId; operator: "and" | "or" }
    | { type: "MOVE_NODE"; nodeId: FilterNodeId; toGroupId: FilterNodeId; toIndex: number }
    | { type: "LOAD_FILTER"; filter: IFilter };
