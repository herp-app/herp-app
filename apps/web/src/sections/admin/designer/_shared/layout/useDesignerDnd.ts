import { createContext, useCallback, useContext, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { ILayoutRegion, PageAreaKind } from 'herp-types';
import {
    PointerSensor,
    KeyboardSensor,
    useSensor,
    useSensors,
    pointerWithin,
    type CollisionDetection,
    type DragEndEvent,
    type DragStartEvent,
} from '@dnd-kit/core';
import {
    createDefaultElement,
    isRootRegionPath,
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
    type ElementPath,
    type LayoutElementType,
} from '../../layouts/LayoutDesignerContext';
import type { ElementPlacerDndExtension } from './ElementPlacer';
import { useHistory } from '../history/HistoryProvider';

/**
 * @file Shared drag-and-drop wiring of the designers: one DndContext for layout drags (palette →
 * region, canvas element moves) and placer drags (fields onto slots), the collision detection
 * (a page-area drag only targets the root region and its gaps) and the history shortcuts.
 */

/** Whether a drag carries a page area: a page-area palette item or a page area on the canvas. */
export function isPageAreaDrag(activeData: Record<string, unknown> | null | undefined): boolean {
    if (activeData?.type === 'palette') return activeData.elementType === 'pageArea';
    if (activeData?.type === 'canvas-element') return activeData.elementKey === 'pageArea';
    return false;
}

/** Whether a layout droppable (a region `drop:` or a `gap:` indicator) belongs to the root region —
 *  the only place a page area may land. */
export function isRootLayoutDroppable(data: Record<string, unknown> | null | undefined): boolean {
    if (data?.type === 'region') return isRootRegionPath(data.path as ElementPath);
    if (data?.type === 'gap') return isRootRegionPath(data.regionPath as ElementPath);
    return false;
}

/**
 * Registry ref for placer DnD extensions. `DesignerDndShell` creates this ref
 * and provides it via context; `<ElementPlacer>` (mounted as a descendant)
 * writes its extension into the ref via useEffect, and the DnD handler reads
 * the ref at drop-time. This works because the placer mounts *below* the
 * shell — a normal context lookup from inside the shell would return null.
 */
export const PlacerRegistryContext = createContext<MutableRefObject<ElementPlacerDndExtension | null> | null>(null);

export function usePlacerRegistryRef(): MutableRefObject<ElementPlacerDndExtension | null> | null {
    return useContext(PlacerRegistryContext);
}

/**
 * Cmd+Z / Cmd+Shift+Z keyboard shortcuts wired to the central `<HistoryProvider>`.
 * True chronological ordering across all modules — pops the latest entry from
 * the unified past stack regardless of which module pushed it.
 */
export function useDesignerHistoryShortcuts() {
    const history = useHistory();

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            const isMod = e.metaKey || e.ctrlKey;
            if (!isMod) return;
            if (e.key === 'z' && !e.shiftKey) {
                e.preventDefault();
                history.undo();
                return;
            }
            if ((e.key === 'z' && e.shiftKey) || e.key === 'y') {
                e.preventDefault();
                history.redo();
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [history]);
}

/**
 * Shared DnD wiring for the new architecture.
 *
 * Lives one level above LayoutDesignerEditor so palette-style components added
 * by ElementPlacer (or other extensions) live inside the same DndContext as
 * the canvas. Routes drag-end events by `activeData.type`:
 *
 *   - 'palette' / 'canvas-element'        → layout dispatch (existing behavior)
 *   - 'element' (palette → slot)          → ElementPlacer's `onPaletteDrop`
 *   - 'slot-element' (existing → slot)    → ElementPlacer's dispatch (SLOT_MOVE/SLOT_REORDER)
 *
 * Slot droppables (`slot:<id>`, `slot-gap:<id>:<i>`) are added by ElementPlacer's
 * slot renderer; layout droppables (`drop:*`, `gap:*`) by the canvas.
 */
export function useDesignerDnd() {
    const layoutDispatch = useLayoutDesignerDispatch();
    const layoutState = useLayoutDesignerState();
    const placerRef = usePlacerRegistryRef();
    // Snapshot the latest root in a ref so the drop callback (memoized for
    // dnd-kit) can scan it for ID collisions without re-creating the handler
    // on every layout edit.
    const rootRef = useRef<ILayoutRegion | undefined>(layoutState.root);
    rootRef.current = layoutState.root;

    const [activeDragData, setActiveDragData] = useState<Record<string, unknown> | null>(null);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor),
    );

    const collisionDetection: CollisionDetection = useCallback((args) => {
        const pointer = args.pointerCoordinates;
        const pointerCollisions = pointerWithin(args);
        const deleteZone = pointerCollisions.find((c) => c.id === 'delete-zone');
        if (deleteZone) return [deleteZone];
        if (!pointer) return [];

        const activeData = args.active?.data?.current as Record<string, unknown> | undefined;

        // Placer drags: prefer slot-gap > slot droppables.
        if (activeData?.type === 'element' || activeData?.type === 'slot-element') {
            const gapContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('slot-gap:'));
            let closestGap: { id: string | number; data: unknown } | null = null;
            let closestGapDist = Infinity;
            for (const container of gapContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                if (pointer.x >= rect.left && pointer.x <= rect.left + rect.width) {
                    const cy = rect.top + rect.height / 2;
                    const dist = Math.abs(pointer.y - cy);
                    if (dist < 24 && dist < closestGapDist) {
                        closestGapDist = dist;
                        closestGap = { id: container.id, data: { droppableContainer: container } };
                    }
                }
            }
            if (closestGap) return [{ id: closestGap.id, data: closestGap.data as Record<string, unknown> }];

            const slotContainers = args.droppableContainers.filter((c) => String(c.id).startsWith('slot:'));
            let bestSlot: { id: string | number; data: unknown; area: number } | null = null;
            for (const container of slotContainers) {
                const rect = container.rect.current;
                if (!rect) continue;
                if (
                    pointer.x >= rect.left
                    && pointer.x <= rect.left + rect.width
                    && pointer.y >= rect.top
                    && pointer.y <= rect.top + rect.height
                ) {
                    const area = rect.width * rect.height;
                    if (!bestSlot || area < bestSlot.area) {
                        bestSlot = { id: container.id, data: { droppableContainer: container }, area };
                    }
                }
            }
            if (bestSlot) return [{ id: bestSlot.id, data: bestSlot.data as Record<string, unknown> }];
            return [];
        }

        // Layout drags: prefer gap > innermost region.
        const isInRect = (r: { left: number; top: number; width: number; height: number }) =>
            pointer.x >= r.left
            && pointer.x <= r.left + r.width
            && pointer.y >= r.top
            && pointer.y <= r.top + r.height;

        const pageAreaDrag = isPageAreaDrag(activeData);
        const layoutContainers = args.droppableContainers.filter((c) => {
            const id = String(c.id);
            if (!id.startsWith('drop:') && !id.startsWith('gap:')) return false;
            return !pageAreaDrag || isRootLayoutDroppable(c.data.current as Record<string, unknown> | undefined);
        });

        let innermostRegion: { id: string | number; data: unknown; area: number } | null = null;
        for (const container of layoutContainers) {
            const id = String(container.id);
            if (!id.startsWith('drop:')) continue;
            const rect = container.rect.current;
            if (!rect || !isInRect(rect)) continue;
            const area = rect.width * rect.height;
            if (!innermostRegion || area < innermostRegion.area) {
                innermostRegion = { id: container.id, data: container.data, area };
            }
        }

        let closestLayoutGap: { id: string | number; data: unknown } | null = null;
        let closestLayoutGapDist = Infinity;
        for (const container of layoutContainers) {
            const id = String(container.id);
            if (!id.startsWith('gap:')) continue;
            const rect = container.rect.current;
            if (!rect) continue;
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.sqrt((pointer.x - cx) ** 2 + (pointer.y - cy) ** 2);
            if (dist < closestLayoutGapDist) {
                closestLayoutGapDist = dist;
                closestLayoutGap = { id: container.id, data: container.data };
            }
        }

        if (closestLayoutGap && closestLayoutGapDist < 60) {
            return [{ id: closestLayoutGap.id, data: { droppableContainer: closestLayoutGap } }];
        }
        if (innermostRegion) {
            return [{ id: innermostRegion.id, data: { droppableContainer: innermostRegion } }];
        }
        if (closestLayoutGap) {
            return [{ id: closestLayoutGap.id, data: { droppableContainer: closestLayoutGap } }];
        }
        return [];
    }, []);

    const handleDragStart = useCallback((event: DragStartEvent) => {
        setActiveDragData((event.active.data.current as Record<string, unknown>) ?? null);
    }, []);

    const handleDragEnd = useCallback(
        (event: DragEndEvent) => {
            setActiveDragData(null);
            const { active, over } = event;
            if (!over || !active.data.current) return;

            const activeData = active.data.current as Record<string, unknown>;
            const overId = String(over.id);
            const overData = (over.data.current ?? {}) as Record<string, unknown>;
            const placer = placerRef?.current ?? null;

            // ── Delete zone ──────────────────────────────────────────
            // canvas-element  → remove the layout element from the tree
            // slot-element    → fully delete the placed element (clears its
            //                    presence in state.elements + every slot it's in)
            if (overId === 'delete-zone') {
                if (activeData.type === 'canvas-element') {
                    layoutDispatch({ type: 'ELEMENT_REMOVE', path: activeData.path as ElementPath });
                } else if (activeData.type === 'slot-element' && placer) {
                    placer.dispatch({ type: 'PLACED_DELETE', id: activeData.elementId as string });
                }
                return;
            }

            // ── Placer drops: slot-gap (insert at index) ─────────────
            if (overId.startsWith('slot-gap:') && placer) {
                const parts = overId.split(':');
                const slotId = parts[1];
                const toIndex = parseInt(parts[2], 10);

                if (activeData.type === 'slot-element') {
                    const elementId = activeData.elementId as string;
                    const fromSlotId = activeData.slotId as string;
                    const fromIndex = activeData.index as number;
                    if (fromSlotId === slotId) {
                        const adjusted = toIndex > fromIndex ? toIndex - 1 : toIndex;
                        if (adjusted !== fromIndex) {
                            placer.dispatch({ type: 'SLOT_REORDER', slotId, elementId, toIndex: adjusted });
                        }
                    } else {
                        placer.dispatch({ type: 'SLOT_MOVE', elementId, fromSlotId, toSlotId: slotId, toIndex });
                    }
                    return;
                }
                if (activeData.type === 'element') {
                    placer.onPaletteDrop?.(activeData, slotId, toIndex);
                    return;
                }
            }

            // ── Placer drops: slot (append) ──────────────────────────
            if (overId.startsWith('slot:') && placer) {
                const slotId = overId.replace('slot:', '');
                if (activeData.type === 'element') {
                    placer.onPaletteDrop?.(activeData, slotId);
                    return;
                }
                if (activeData.type === 'slot-element') {
                    const fromSlotId = activeData.slotId as string;
                    const elementId = activeData.elementId as string;
                    if (fromSlotId !== slotId) {
                        placer.dispatch({ type: 'SLOT_MOVE', elementId, fromSlotId, toSlotId: slotId });
                    }
                    return;
                }
            }

            // ── Layout drops: gap indicator (insert at index) ────────
            if (overData.type === 'gap') {
                const regionPath = overData.regionPath as ElementPath;
                const toIndex = overData.index as number;

                if (activeData.type === 'palette') {
                    const elementType = activeData.elementType as LayoutElementType;
                    const element = createDefaultElement(elementType, {
                        regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                        pageArea: activeData.pageArea as PageAreaKind | undefined,
                        root: rootRef.current,
                    });
                    layoutDispatch({ type: 'ELEMENT_ADD', parentPath: regionPath, element, index: toIndex });
                } else if (activeData.type === 'canvas-element') {
                    layoutDispatch({
                        type: 'ELEMENT_MOVE',
                        fromPath: activeData.path as ElementPath,
                        toParentPath: regionPath,
                        toIndex,
                    });
                }
                return;
            }

            // ── Layout drops: region (append) ────────────────────────
            if (activeData.type === 'palette' && overData.type === 'region') {
                const elementType = activeData.elementType as LayoutElementType;
                const element = createDefaultElement(elementType, {
                    regionLayout: activeData.regionLayout as 'stack' | 'grid' | undefined,
                    pageArea: activeData.pageArea as PageAreaKind | undefined,
                    root: rootRef.current,
                });
                layoutDispatch({ type: 'ELEMENT_ADD', parentPath: overData.path as ElementPath, element });
                return;
            }
            if (activeData.type === 'canvas-element' && overData.type === 'region') {
                layoutDispatch({
                    type: 'ELEMENT_MOVE',
                    fromPath: activeData.path as ElementPath,
                    toParentPath: overData.path as ElementPath,
                    toIndex: 999,
                });
            }
        },
        [layoutDispatch, placerRef],
    );

    return {
        sensors,
        collisionDetection,
        handleDragStart,
        handleDragEnd,
        activeDragData,
        setActiveDragData,
    };
}
