import type { IPlacedElement, ElementPlacerAction } from './elementPlacerReducer';
import { useCallback, useRef, useState } from 'react';
import {
    PointerSensor,
    KeyboardSensor,
    useSensor,
    useSensors,
    pointerWithin,
    type DragEndEvent,
    type DragStartEvent,
    type CollisionDetection,
} from '@dnd-kit/core';
import {
    createDefaultElement,
    type ElementPath,
    type LayoutElementType,
} from '../layouts/LayoutDesignerContext';

export interface ElementPlacerDndConfig<T extends IPlacedElement = IPlacedElement> {
    /**
     * Called when a new element is dropped from the palette onto a slot.
     * Should dispatch ELEMENT_SET + SLOT_ASSIGN. Return the element to place,
     * or handle dispatching yourself and return undefined.
     */
    onElementDrop?: (elementData: Record<string, unknown>, slotId: string, index?: number) => void;
}

export function useElementPlacerDnd<T extends IPlacedElement>(
    dispatch: (action: ElementPlacerAction<T>) => void,
    config?: ElementPlacerDndConfig<T>,
) {
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    // Collision detection: slot-gaps > slots > layout gaps/regions
    const collisionDetection: CollisionDetection = useCallback((args) => {
        // Check if pointer is inside the canvas area
        if (canvasRef.current && args.pointerCoordinates) {
            const rect = canvasRef.current.getBoundingClientRect();
            const { x, y } = args.pointerCoordinates;
            const isOverCanvas = x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
            if (!isOverCanvas) {
                const pointerCollisions = pointerWithin(args);
                const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
                return deleteZone ? [deleteZone] : [];
            }
        }

        const pointerCollisions = pointerWithin(args);
        const deleteZone = pointerCollisions.find(c => c.id === 'delete-zone');
        if (deleteZone) return [deleteZone];

        const pointer = args.pointerCoordinates;
        if (!pointer) return [];

        const activeData = args.active?.data?.current as Record<string, unknown> | undefined;

        // For element drags and slot-element drags, prefer gap indicators > slot droppables
        if (activeData?.type === 'element' || activeData?.type === 'slot-element') {
            // 1. Slot-gap indicators (between elements in a slot)
            const gapContainers = args.droppableContainers.filter(c =>
                String(c.id).startsWith('slot-gap:'),
            );
            let closestGap: { id: string | number; data: any } | null = null;
            let closestGapDist = Infinity;
            for (const container of gapContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                const cy = rect.top + rect.height / 2;
                if (pointer.x >= rect.left && pointer.x <= rect.left + rect.width) {
                    const dist = Math.abs(pointer.y - cy);
                    if (dist < 24 && dist < closestGapDist) {
                        closestGapDist = dist;
                        closestGap = { id: container.id, data: { droppableContainer: container } };
                    }
                }
            }
            if (closestGap) return [{ id: closestGap.id, data: closestGap.data }];

            // 2. Slot containers (empty or filled)
            const slotContainers = args.droppableContainers.filter(c => {
                const id = String(c.id);
                return id.startsWith('slot:') && !id.includes('slot-gap:') && !id.includes('slot-element:');
            });
            let best: { id: string | number; data: any; area: number } | null = null;
            for (const container of slotContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                if (pointer.x >= rect.left && pointer.x <= rect.left + rect.width &&
                    pointer.y >= rect.top && pointer.y <= rect.top + rect.height) {
                    const area = rect.width * rect.height;
                    if (!best || area < best.area) {
                        best = { id: container.id, data: { droppableContainer: container }, area };
                    }
                }
            }
            if (best) return [{ id: best.id, data: best.data }];
            return [];
        }

        // Layout element drags (palette, canvas-element)
        const isLayoutDropId = (id: string) => id.startsWith('drop:');
        const isLayoutGapId = (id: string) => id.startsWith('gap:');

        const isInRect = (r: { left: number; top: number; width: number; height: number }) =>
            pointer.x >= r.left && pointer.x <= r.left + r.width &&
            pointer.y >= r.top && pointer.y <= r.top + r.height;

        const containers = args.droppableContainers.filter(c => {
            const id = String(c.id);
            return isLayoutDropId(id) || isLayoutGapId(id);
        });

        let innermostRegion: { id: string | number; data: any; area: number } | null = null;
        for (const container of containers) {
            const id = String(container.id);
            if (!isLayoutDropId(id)) continue;
            const rect = container.rect.current;
            if (!rect || !isInRect(rect)) continue;
            const area = rect.width * rect.height;
            if (!innermostRegion || area < innermostRegion.area) {
                innermostRegion = { id: container.id, data: container.data, area };
            }
        }

        let closestGap: { id: string | number; data: any } | null = null;
        let closestGapDist = Infinity;
        for (const container of containers) {
            const id = String(container.id);
            if (!isLayoutGapId(id)) continue;
            const rect = container.rect.current;
            if (!rect) continue;
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.sqrt((pointer.x - cx) ** 2 + (pointer.y - cy) ** 2);
            if (dist < closestGapDist) {
                closestGapDist = dist;
                closestGap = { id: container.id, data: container.data };
            }
        }

        if (closestGap && closestGapDist < 60) {
            return [{ id: closestGap.id, data: { droppableContainer: closestGap } }];
        }
        if (innermostRegion) {
            return [{ id: innermostRegion.id, data: { droppableContainer: innermostRegion } }];
        }
        if (closestGap) {
            return [{ id: closestGap.id, data: { droppableContainer: closestGap } }];
        }
        return [];
    }, []);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        setActiveDragData((event.active.data.current as Record<string, unknown>) ?? null);
    }, []);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        setActiveDragData(null);
        const { active, over } = event;
        if (!over || !active.data.current) return;

        const activeData = active.data.current as Record<string, unknown>;
        const overId = String(over.id);
        const overData = (over.data.current ?? {}) as Record<string, unknown>;

        // Drop on delete zone
        if (overId === 'delete-zone') {
            if (activeData.type === 'canvas-element') {
                dispatch({ type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath } as any);
            }
            if (activeData.type === 'slot-element') {
                dispatch({
                    type: 'SLOT_UNASSIGN',
                    slotId: activeData.slotId as string,
                    elementId: activeData.elementId as string,
                });
            }
            return;
        }

        // Element or slot-element dropped on a slot-gap (reorder / insert at position)
        if (overId.startsWith('slot-gap:')) {
            const parts = overId.split(':');
            const slotId = parts[1];
            const toIndex = parseInt(parts[2], 10);

            if (activeData.type === 'slot-element') {
                const elementId = activeData.elementId as string;
                const fromSlotId = activeData.slotId as string;
                const fromIndex = activeData.index as number;

                if (fromSlotId === slotId) {
                    const adjustedIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
                    if (adjustedIndex !== fromIndex) {
                        dispatch({ type: 'SLOT_REORDER', slotId, elementId, toIndex: adjustedIndex });
                    }
                } else {
                    dispatch({ type: 'SLOT_MOVE', elementId, fromSlotId, toSlotId: slotId, toIndex });
                }
                return;
            }

            if (activeData.type === 'element') {
                config?.onElementDrop?.(activeData, slotId, toIndex);
                return;
            }
        }

        // Element from palette dropped on a slot
        if (activeData.type === 'element' && overId.startsWith('slot:')) {
            const slotId = overId.replace('slot:', '');
            config?.onElementDrop?.(activeData, slotId);
            return;
        }

        // Slot-element dragged onto another slot (move between slots)
        if (activeData.type === 'slot-element' && overId.startsWith('slot:')) {
            const fromSlotId = activeData.slotId as string;
            const elementId = activeData.elementId as string;
            const toSlotId = overId.replace('slot:', '');

            if (fromSlotId === toSlotId) return;

            dispatch({
                type: 'SLOT_MOVE',
                elementId,
                fromSlotId,
                toSlotId,
            });
            return;
        }

        // Layout palette element → gap indicator
        if (overData.type === 'gap') {
            const regionPath = overData.regionPath as ElementPath;
            const toIndex = overData.index as number;

            if (activeData.type === 'palette') {
                const elementType = activeData.elementType as LayoutElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                });
                dispatch({ type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex } as any);
            } else if (activeData.type === 'canvas-element') {
                dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: regionPath, toIndex } as any);
            }
            return;
        }

        // Layout palette → region (fallback: append)
        if (activeData.type === 'palette' && overData.type === 'region') {
            const elementType = activeData.elementType as LayoutElementType;
            const element = createDefaultElement(elementType, {
                regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
            });
            dispatch({ type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element } as any);
            return;
        }

        // Move canvas element to region (fallback: append)
        if (activeData.type === 'canvas-element' && overData.type === 'region') {
            dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: overData.path as ElementPath, toIndex: 999 } as any);
            return;
        }
    }, [dispatch, config]);

    return {
        sensors,
        collisionDetection,
        activeDragData,
        setActiveDragData,
        canvasRef,
        handleDragStart,
        handleDragEnd,
    };
}
