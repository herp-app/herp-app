import type { IFormDesignerFieldConfiguration, FormDesignerAction } from './FormDesignerContext';
import type { IForm } from 'herp-types';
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

export function useFormDesignerDnd(
    dispatch: (action: FormDesignerAction) => void,
    formConfiguration: IForm,
) {
    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);
    const canvasRef = useRef<HTMLDivElement>(null);

    // DnD sensors
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    // Collision detection: merged from layout + field-aware slot detection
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

        // For field drags and slot-field drags, prefer gap indicators > slot droppables
        const activeData = args.active?.data?.current as Record<string, unknown> | undefined;
        if (activeData?.type === 'field' || activeData?.type === 'embedded' || activeData?.type === 'slot-field' || activeData?.type === 'sub-slot-field') {
            // 1. Check for slot-gap indicators (blue bar between fields) — closest to pointer
            const gapContainers = args.droppableContainers.filter(c => {
                const id = String(c.id);
                return id.startsWith('slot-gap:') || id.includes(':slot-gap:');
            });
            let closestGap: { id: string | number; data: any } | null = null;
            let closestGapDist = Infinity;
            for (const container of gapContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                // Expand hit area: full width of the gap, generous vertical tolerance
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

            // 2. Fall back to slot container (for empty slots or general drop)
            const slotContainers = args.droppableContainers.filter(c => {
                const id = String(c.id);
                return (id.startsWith('slot:') || id.includes(':slot:')) && !id.includes('slot-gap:') && !id.includes('slot-field:');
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

        // Layout element drags: same logic as LayoutDesigner
        // Also match sub-layout prefixed IDs (sub:X:drop:..., sub:X:gap:...)
        const isLayoutDropId = (id: string) => id.startsWith('drop:') || /^sub:[^:]+:drop:/.test(id);
        const isLayoutGapId = (id: string) => id.startsWith('gap:') || /^sub:[^:]+:gap:/.test(id);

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
        const activeId = String(active.id);
        const overId = String(over.id);
        const overData = (over.data.current ?? {}) as Record<string, unknown>;

        // Helper: parse sub-layout prefix from DnD ID
        const parseSubPrefix = (id: string) => {
            const m = id.match(/^sub:([^:]+):(.+)$/);
            return m ? { fieldHid: m[1], innerId: m[2] } : { fieldHid: undefined, innerId: id };
        };

        // Helper: extract innermost sub-slot info from potentially nested IDs
        // e.g. "sub:docHid:sub:multipleHid:slot:items" → { fieldHid: "multipleHid", slotId: "items" }
        const parseInnerSubSlot = (id: string): { fieldHid: string; slotId: string } | null => {
            const m = id.match(/sub:([^:]+):slot:([^:]+)$/);
            return m ? { fieldHid: m[1], slotId: m[2] } : null;
        };
        const parseInnerSubSlotGap = (id: string): { fieldHid: string; slotId: string; index: number } | null => {
            const m = id.match(/sub:([^:]+):slot-gap:([^:]+):(\d+)$/);
            return m ? { fieldHid: m[1], slotId: m[2], index: parseInt(m[3], 10) } : null;
        };

        // Drop on delete zone
        if (overId === 'delete-zone') {
            if (activeData.type === 'canvas-element') {
                const { fieldHid } = parseSubPrefix(activeId);
                if (fieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid, action: { type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath } });
                } else {
                    dispatch({ type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath });
                }
            }
            if (activeData.type === 'slot-field') {
                dispatch({
                    type: 'SLOT_UNASSIGN',
                    slotId: activeData.slotId as string,
                    fieldId: activeData.fieldId as string,
                    clearSubSlots: true,
                });
            }
            if (activeData.type === 'sub-slot-field') {
                dispatch({
                    type: 'SUB_SLOT_UNASSIGN',
                    fieldHid: activeData.fieldHid as string,
                    slotId: activeData.slotId as string,
                    fieldId: activeData.fieldId as string,
                });
                // Also delete the field element (it's no longer assigned anywhere)
                dispatch({
                    type: 'FIELD_DELETE',
                    id: activeData.fieldId as string,
                });
            }
            return;
        }

        // Field or slot-field dropped on a slot-gap (reorder / insert at position)
        if (overId.startsWith('slot-gap:')) {
            // slot-gap:${slotId}:${index}
            const parts = overId.split(':');
            const slotId = parts[1];
            const toIndex = parseInt(parts[2], 10);

            if (activeData.type === 'slot-field') {
                const fieldId = activeData.fieldId as string;
                const fromSlotId = activeData.slotId as string;
                const fromIndex = activeData.index as number;

                if (fromSlotId === slotId) {
                    // Reorder within same slot
                    const adjustedIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
                    if (adjustedIndex !== fromIndex) {
                        dispatch({ type: 'SLOT_REORDER', slotId, fieldId, toIndex: adjustedIndex });
                    }
                } else {
                    // Move between slots at specific position
                    dispatch({ type: 'SLOT_MOVE_FIELD', fieldId, fromSlotId, toSlotId: slotId, toIndex });
                }
                return;
            }

            if (activeData.type === 'sub-slot-field') {
                // Cross-context: sub-slot → main layout slot-gap
                const fieldId = activeData.fieldId as string;
                const fromFieldHid = activeData.fieldHid as string;
                const fromSlotId = activeData.slotId as string;
                dispatch({ type: 'SUB_SLOT_UNASSIGN', fieldHid: fromFieldHid, slotId: fromSlotId, fieldId });
                dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId, index: toIndex });
                return;
            }

            if (activeData.type === 'embedded') {
                const embeddedHid = activeData.hid as string;
                dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId: embeddedHid, index: toIndex });
                return;
            }

            if (activeData.type === 'field') {
                const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
                if (!fieldItem) return;

                const entityHid = formConfiguration.entity?._hid?.toString() ?? '';
                dispatch({
                    type: 'FIELD_SET',
                    field: {
                        id: fieldItem.id,
                        configuration: fieldItem.configuration,
                        isNew: fieldItem.isNew,
                        isReused: fieldItem.isReused,
                        parent: entityHid,
                    },
                });
                dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId: fieldItem.id, index: toIndex });

                if (fieldItem.isNew) {
                    dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
                }
                return;
            }
        }

        // Sub-slot-gap: reorder within sub-layout slots
        if (overId.includes(':slot-gap:')) {
            const parsed = parseInnerSubSlotGap(overId);
            if (!parsed) return;
            const { fieldHid, slotId, index: toIndex } = parsed;

            if (activeData.type === 'sub-slot-field') {
                const fieldId = activeData.fieldId as string;
                const fromSlotId = activeData.slotId as string;
                const fromIndex = activeData.index as number;
                const fromFieldHid = activeData.fieldHid as string;

                if (fromFieldHid === fieldHid && fromSlotId === slotId) {
                    const adjustedIndex = toIndex > fromIndex ? toIndex - 1 : toIndex;
                    if (adjustedIndex !== fromIndex) {
                        dispatch({
                            type: 'SUB_SLOT_UNASSIGN',
                            fieldHid,
                            slotId,
                            fieldId,
                        });
                        dispatch({
                            type: 'SUB_SLOT_ASSIGN',
                            fieldHid,
                            slotId,
                            fieldId,
                            index: adjustedIndex,
                        });
                    }
                } else {
                    // Move between slots (same or different sub-layout)
                    dispatch({ type: 'SUB_SLOT_UNASSIGN', fieldHid: fromFieldHid, slotId: fromSlotId, fieldId });
                    dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId, fieldId, index: toIndex });
                }
                return;
            }

            if (activeData.type === 'slot-field') {
                // Cross-context: main layout slot → sub-slot-gap
                const fieldId = activeData.fieldId as string;
                const fromSlotId = activeData.slotId as string;
                dispatch({ type: 'SLOT_UNASSIGN', slotId: fromSlotId, fieldId });
                dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId, fieldId, index: toIndex });
                return;
            }

            if (activeData.type === 'field') {
                const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
                if (!fieldItem) return;

                dispatch({
                    type: 'FIELD_SET',
                    field: {
                        id: fieldItem.id,
                        configuration: fieldItem.configuration,
                        isNew: fieldItem.isNew,
                        isReused: fieldItem.isReused,
                        parent: fieldHid,
                    },
                });
                dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId, fieldId: fieldItem.id, index: toIndex });

                if (fieldItem.isNew) {
                    dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
                }
                return;
            }
        }

        // Field from sidebar dropped on a sub-slot (document/block sub-layout)
        if (activeData.type === 'field' && overId.includes(':slot:') && !overId.includes(':slot-gap:')) {
            const parsed = parseInnerSubSlot(overId);
            if (!parsed) return;
            const { fieldHid, slotId } = parsed;
            const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
            if (!fieldItem) return;

            dispatch({
                type: 'FIELD_SET',
                field: {
                    id: fieldItem.id,
                    configuration: fieldItem.configuration,
                    isNew: fieldItem.isNew,
                    isReused: fieldItem.isReused,
                    parent: fieldHid,
                },
            });

            dispatch({
                type: 'SUB_SLOT_ASSIGN',
                fieldHid,
                slotId,
                fieldId: fieldItem.id,
            });

            if (fieldItem.isNew) {
                dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
            }
            return;
        }

        // Embedded layout dropped on a slot
        if (activeData.type === 'embedded' && overId.startsWith('slot:')) {
            const slotId = overId.replace('slot:', '');
            const embeddedHid = activeData.hid as string;
            dispatch({ type: 'SLOT_ASSIGN', slotId, fieldId: embeddedHid });
            return;
        }

        // Field from sidebar dropped on a slot
        if (activeData.type === 'field' && overId.startsWith('slot:')) {
            const slotId = overId.replace('slot:', '');
            const fieldItem = activeData.item as Omit<IFormDesignerFieldConfiguration, 'parent'>;
            if (!fieldItem) return;

            // Add field to elements if new
            const entityHid = formConfiguration.entity?._hid?.toString() ?? '';
            dispatch({
                type: 'FIELD_SET',
                field: {
                    id: fieldItem.id,
                    configuration: fieldItem.configuration,
                    isNew: fieldItem.isNew,
                    isReused: fieldItem.isReused,
                    parent: entityHid,
                },
            });

            // Assign to slot (appended at end)
            dispatch({
                type: 'SLOT_ASSIGN',
                slotId,
                fieldId: fieldItem.id,
            });

            // Open field edit for new fields
            if (fieldItem.isNew) {
                dispatch({ type: 'EDIT_FIELD', id: fieldItem.id });
            }
            return;
        }

        // Slot-field dragged onto another slot (move between slots or reorder within)
        if (activeData.type === 'slot-field' && overId.startsWith('slot:')) {
            const fromSlotId = activeData.slotId as string;
            const fieldId = activeData.fieldId as string;
            const toSlotId = overId.replace('slot:', '');

            if (fromSlotId === toSlotId) {
                // Reorder within the same slot — no-op on simple drop (handled by sortable if needed)
                return;
            }

            dispatch({
                type: 'SLOT_MOVE_FIELD',
                fieldId,
                fromSlotId,
                toSlotId,
            });
            return;
        }

        // Slot-field (main layout) dragged onto a sub-slot (cross-context move)
        if (activeData.type === 'slot-field' && overId.includes(':slot:') && !overId.includes(':slot-gap:')) {
            const parsed = parseInnerSubSlot(overId);
            if (!parsed) return;
            const fieldId = activeData.fieldId as string;
            const fromSlotId = activeData.slotId as string;

            dispatch({ type: 'SLOT_UNASSIGN', slotId: fromSlotId, fieldId });
            dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid: parsed.fieldHid, slotId: parsed.slotId, fieldId });
            return;
        }

        // Sub-slot-field dragged onto a sub-slot (move within or across sub-layouts)
        if (activeData.type === 'sub-slot-field' && overId.includes(':slot:') && !overId.includes(':slot-gap:')) {
            const parsed = parseInnerSubSlot(overId);
            if (!parsed) return;
            const fromFieldHid = activeData.fieldHid as string;
            const fromSlotId = activeData.slotId as string;
            const fieldId = activeData.fieldId as string;

            if (fromFieldHid === parsed.fieldHid && fromSlotId === parsed.slotId) return;

            dispatch({
                type: 'SUB_SLOT_UNASSIGN',
                fieldHid: fromFieldHid,
                slotId: fromSlotId,
                fieldId,
            });
            dispatch({
                type: 'SUB_SLOT_ASSIGN',
                fieldHid: parsed.fieldHid,
                slotId: parsed.slotId,
                fieldId,
            });
            return;
        }

        // Sub-slot-field dragged onto a main slot (cross-context move)
        if (activeData.type === 'sub-slot-field' && overId.startsWith('slot:')) {
            const toSlotId = overId.replace('slot:', '');
            const fieldId = activeData.fieldId as string;
            const fromFieldHid = activeData.fieldHid as string;
            const fromSlotId = activeData.slotId as string;

            dispatch({
                type: 'SUB_SLOT_UNASSIGN',
                fieldHid: fromFieldHid,
                slotId: fromSlotId,
                fieldId,
            });
            dispatch({ type: 'SLOT_ASSIGN', slotId: toSlotId, fieldId });
            return;
        }

        // Layout palette element → gap indicator
        if (overData.type === 'gap') {
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const regionPath = overData.regionPath as ElementPath;
            const toIndex = overData.index as number;

            if (activeData.type === 'palette') {
                const elementType = activeData.elementType as LayoutElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                });
                if (overFieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex } });
                } else {
                    dispatch({ type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex });
                }
            } else if (activeData.type === 'canvas-element') {
                const { fieldHid: activeFieldHid } = parseSubPrefix(activeId);
                // Only allow moves within same context
                if (activeFieldHid === overFieldHid) {
                    if (overFieldHid) {
                        dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: regionPath, toIndex } });
                    } else {
                        dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: regionPath, toIndex });
                    }
                }
            }
            return;
        }

        // Layout palette → region (fallback: append)
        if (activeData.type === 'palette' && overData.type === 'region') {
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const elementType = activeData.elementType as LayoutElementType;
            const element = createDefaultElement(elementType, {
                regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
            });
            if (overFieldHid) {
                dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element } });
            } else {
                dispatch({ type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element });
            }
            return;
        }

        // Move canvas element to region (fallback: append)
        if (activeData.type === 'canvas-element' && overData.type === 'region') {
            const { fieldHid: overFieldHid } = parseSubPrefix(overId);
            const { fieldHid: activeFieldHid } = parseSubPrefix(activeId);
            // Only allow moves within same context
            if (activeFieldHid === overFieldHid) {
                if (overFieldHid) {
                    dispatch({ type: 'SUB_LAYOUT_UPDATE', fieldHid: overFieldHid, action: { type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: overData.path as ElementPath, toIndex: 999 } });
                } else {
                    dispatch({ type: 'ELEMENT_MOVE', fromPath: activeData.path as ElementPath, toParentPath: overData.path as ElementPath, toIndex: 999 });
                }
            }
            return;
        }
    }, [dispatch, formConfiguration]);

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
