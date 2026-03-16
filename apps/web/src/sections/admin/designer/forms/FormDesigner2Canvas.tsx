import type { IFormDesignerFieldConfiguration } from './FormDesigner2Context';
import type { ElementPath } from '../layouts2/LayoutDesigner2Context';
import { useCallback, useContext } from 'react';
import { Box, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { CanvasSlotContext, CanvasIdPrefixContext, type CanvasSlotRenderer } from '../layouts2/LayoutDesigner2Canvas';
import LayoutDesigner2Canvas from '../layouts2/LayoutDesigner2Canvas';
import { useFormDesigner2State } from './FormDesigner2Context';
import FormDesignerFieldPreview2 from './FormDesignerFieldPreview2';

// ── Empty slot drop target ────────────────────────────────────────────

function SlotDropTarget({ slotId }: { slotId: string }) {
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
                Drop field here
            </Typography>
        </Box>
    );
}

// ── Gap indicator between fields ──────────────────────────────────────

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

// ── Slot with fields (multiple, sortable) ─────────────────────────────

function SlotWithFields({ fields, slotId }: {
    fields: IFormDesignerFieldConfiguration[];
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
            {fields.map((field, index) => (
                <Box key={field.id}>
                    <SlotGapIndicator slotId={slotId} index={index} />
                    <DraggableFieldInSlot
                        field={field}
                        slotId={slotId}
                        index={index}
                    />
                </Box>
            ))}
            <SlotGapIndicator slotId={slotId} index={fields.length} />
        </Box>
    );
}

// ── Individual draggable field inside a slot ──────────────────────────

function DraggableFieldInSlot({ field, slotId, index }: {
    field: IFormDesignerFieldConfiguration;
    slotId: string;
    index: number;
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    // Extract fieldHid from prefix (e.g. "sub:123:" → "123")
    const subMatch = prefix.match(/^sub:([^:]+):$/);
    const fieldHid = subMatch?.[1];
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `${prefix}slot-field:${slotId}:${field.id}`,
        data: fieldHid
            ? { type: 'sub-slot-field', fieldId: field.id, fieldHid, slotId, index }
            : { type: 'slot-field', fieldId: field.id, slotId, index },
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
            {/* Field preview (interactive — not draggable itself) */}
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <FormDesignerFieldPreview2 element={field} />
            </Box>
        </Box>
    );
}

// ── Slot renderer hook (reusable for main + sub-layouts) ─────────────

export function useSlotRenderer(
    slotAssignments: Record<string, string[]>,
    elements: IFormDesignerFieldConfiguration[],
): CanvasSlotRenderer {
    return useCallback((slotData, _path) => {
        const fieldIds = slotAssignments[slotData.id];
        if (!fieldIds || fieldIds.length === 0) {
            return <SlotDropTarget slotId={slotData.id} />;
        }

        const fields = fieldIds
            .map(id => elements.find(e => e.id === id))
            .filter((f): f is IFormDesignerFieldConfiguration => !!f);

        if (fields.length === 0) {
            return <SlotDropTarget slotId={slotData.id} />;
        }

        return <SlotWithFields fields={fields} slotId={slotData.id} />;
    }, [slotAssignments, elements]);
}

// ── Canvas wrapper that provides slot rendering ───────────────────────

export default function FormDesigner2Canvas() {
    const { slotAssignments, elements } = useFormDesigner2State();
    const renderSlot = useSlotRenderer(slotAssignments, elements);

    return (
        <CanvasSlotContext.Provider value={renderSlot}>
            <LayoutDesigner2Canvas />
        </CanvasSlotContext.Provider>
    );
}
