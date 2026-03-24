import type { IPlacedElement } from './elementPlacerReducer';
import type { ElementPath } from '../layouts/LayoutDesignerContext';
import { useCallback, useContext } from 'react';
import { Box, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { CanvasSlotContext, CanvasIdPrefixContext, type CanvasSlotRenderer } from '../layouts/LayoutDesignerCanvas';
import LayoutDesignerCanvas from '../layouts/LayoutDesignerCanvas';
import { useElementPlacerState } from './ElementPlacerContext';

// ── Configuration Context ────────────────────────────────────────────

export type ElementPreviewRenderer<T extends IPlacedElement = IPlacedElement> = (element: T) => React.ReactNode;

import React, { createContext } from 'react';

/** Context for the element preview renderer — injected by the consumer */
export const ElementPreviewContext = createContext<ElementPreviewRenderer>(() => null);

// ── Empty slot drop target ───────────────────────────────────────────

function SlotDropTarget({ slotId, emptyLabel }: { slotId: string; emptyLabel?: string }) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}slot:${slotId}`,
        data: { type: 'slot', slotId },
    });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                border: '2px dashed',
                borderColor: isOver ? 'primary.main' : 'grey.300',
                borderRadius: 1,
                p: 1.5,
                minHeight: 48,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: isOver ? 'action.hover' : 'transparent',
                transition: 'all 0.15s ease',
            }}
        >
            <Typography variant="body2" sx={{ color: 'text.disabled', fontStyle: 'italic' }}>
                {emptyLabel ?? 'Drop element here'}
            </Typography>
        </Box>
    );
}

// ── Gap indicator between elements ───────────────────────────────────

function SlotGapIndicator({ slotId, index }: { slotId: string; index: number }) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}slot-gap:${slotId}:${index}`,
        data: { type: 'slot-gap', slotId, index },
    });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                height: isOver ? 3 : 0,
                mx: 1,
                bgcolor: isOver ? 'primary.main' : 'transparent',
                borderRadius: 1,
                transition: 'height 0.15s ease, background-color 0.15s ease',
            }}
        />
    );
}

// ── Slot with elements ───────────────────────────────────────────────

function SlotWithElements<T extends IPlacedElement>({ elements, slotId }: {
    elements: T[];
    slotId: string;
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}slot:${slotId}`,
        data: { type: 'slot', slotId },
    });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                borderRadius: 1,
                border: '1px solid',
                borderColor: isOver ? 'primary.main' : 'divider',
                transition: 'all 0.15s ease',
                minHeight: 24,
            }}
        >
            {elements.map((element, index) => (
                <Box key={element.id}>
                    <SlotGapIndicator slotId={slotId} index={index} />
                    <DraggableElementInSlot element={element} slotId={slotId} index={index} />
                </Box>
            ))}
            <SlotGapIndicator slotId={slotId} index={elements.length} />
        </Box>
    );
}

// ── Draggable element inside a slot ──────────────────────────────────

function DraggableElementInSlot<T extends IPlacedElement>({ element, slotId, index }: {
    element: T;
    slotId: string;
    index: number;
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    const renderPreview = useContext(ElementPreviewContext);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `${prefix}slot-element:${slotId}:${element.id}`,
        data: { type: 'slot-element', elementId: element.id, slotId, index },
    });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                display: 'flex',
                alignItems: 'stretch',
                opacity: isDragging ? 0.3 : 1,
                transition: 'opacity 0.15s ease',
                '&:not(:last-child)': {
                    borderBottom: '1px solid',
                    borderColor: 'divider',
                },
            }}
        >
            {/* Drag handle */}
            <Box
                {...listeners}
                {...attributes}
                sx={{
                    display: 'flex',
                    alignItems: 'center',
                    px: 0.5,
                    cursor: 'grab',
                    color: 'text.disabled',
                    '&:hover': { color: 'text.secondary' },
                    flexShrink: 0,
                }}
            >
                <DragIndicatorIcon fontSize="small" />
            </Box>
            {/* Element preview */}
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                {renderPreview(element)}
            </Box>
        </Box>
    );
}

// ── Slot renderer hook ───────────────────────────────────────────────

export function useSlotRenderer<T extends IPlacedElement>(
    slotAssignments: Record<string, string[]>,
    elements: T[],
    emptyLabel?: string,
): CanvasSlotRenderer {
    return useCallback((slotData, _path) => {
        const elementIds = slotAssignments[slotData.id];
        if (!elementIds || elementIds.length === 0) {
            return <SlotDropTarget slotId={slotData.id} emptyLabel={emptyLabel} />;
        }

        const slotElements = elementIds
            .map(id => elements.find(e => e.id === id))
            .filter((e): e is T => !!e);

        if (slotElements.length === 0) {
            return <SlotDropTarget slotId={slotData.id} emptyLabel={emptyLabel} />;
        }

        return <SlotWithElements elements={slotElements} slotId={slotData.id} />;
    }, [slotAssignments, elements, emptyLabel]);
}

// ── Canvas wrapper ───────────────────────────────────────────────────

export default function ElementPlacerCanvas({ emptyLabel }: { emptyLabel?: string }) {
    const { slotAssignments, elements } = useElementPlacerState();
    const renderSlot = useSlotRenderer(slotAssignments, elements, emptyLabel);

    return (
        <CanvasSlotContext.Provider value={renderSlot}>
            <LayoutDesignerCanvas />
        </CanvasSlotContext.Provider>
    );
}
