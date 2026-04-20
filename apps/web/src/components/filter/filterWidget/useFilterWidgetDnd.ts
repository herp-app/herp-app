import { useCallback, useRef, useState } from "react";
import { KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent, DragOverEvent, DragStartEvent } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import type { FilterAction, FilterGroup, FilterNode, FilterNodeId } from "./types";
import { isFilterGroup } from "./types";

/**
 * Find the parent group of a node by its ID.
 */
function findParentGroup(root: FilterGroup, nodeId: FilterNodeId): FilterGroup | undefined {
    for (const child of root.children) {
        if (child.id === nodeId) return root;
        if (isFilterGroup(child)) {
            const found = findParentGroup(child, nodeId);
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

export function useFilterWidgetDnd(state: FilterGroup, dispatch: React.Dispatch<FilterAction>) {
    const [activeNode, setActiveNode] = useState<FilterNode | null>(null);
    const lastOverGroupId = useRef<string | null>(null);

    const sensors = useSensors(
        useSensor(PointerSensor, {activationConstraint: {distance: 5}}),
        useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
    );

    const handleDragStart = useCallback((event: DragStartEvent) => {
        const data = event.active.data.current;
        if (data?.node) {
            setActiveNode(data.node as FilterNode);
        }
        lastOverGroupId.current = null;
    }, []);

    const handleDragOver = useCallback((event: DragOverEvent) => {
        const {active, over} = event;
        if (!over || active.id === over.id) return;

        const activeId = active.id as string;
        const overId = over.id as string;

        const activeParent = findParentGroup(state, activeId);
        if (!activeParent) return;

        // Determine which group the over item belongs to
        const overData = over.data.current;
        let overGroupId: string | undefined;

        if (overData?.type === "group") {
            // Dragging over a group container -- drop into it
            overGroupId = overId;
        } else {
            // Dragging over a condition or group item -- find its parent
            const overParent = findParentGroup(state, overId);
            overGroupId = overParent?.id;
        }

        if (!overGroupId || overGroupId === activeParent.id) return;

        // Prevent duplicate moves to the same group
        if (lastOverGroupId.current === overGroupId) return;
        lastOverGroupId.current = overGroupId;

        const targetGroup = findGroup(state, overGroupId);
        if (!targetGroup) return;

        // Find index of the over item within its group
        const overIndex = targetGroup.children.findIndex(c => c.id === overId);
        const targetIndex = overIndex >= 0 ? overIndex : targetGroup.children.length;

        dispatch({
            type: "MOVE_NODE",
            nodeId: activeId,
            toGroupId: overGroupId,
            toIndex: targetIndex,
        });
    }, [state, dispatch]);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        setActiveNode(null);
        lastOverGroupId.current = null;

        const {active, over} = event;
        if (!over || active.id === over.id) return;

        const activeId = active.id as string;
        const overId = over.id as string;

        const activeParent = findParentGroup(state, activeId);
        const overParent = findParentGroup(state, overId);

        if (!activeParent) return;

        // Same group reorder
        if (activeParent.id === overParent?.id) {
            const overIndex = activeParent.children.findIndex(c => c.id === overId);
            if (overIndex >= 0) {
                dispatch({
                    type: "MOVE_NODE",
                    nodeId: activeId,
                    toGroupId: activeParent.id,
                    toIndex: overIndex,
                });
            }
        }
    }, [state, dispatch]);

    return {
        sensors,
        activeNode,
        handleDragStart,
        handleDragOver,
        handleDragEnd,
    };
}
