import type { IFormDesignerFieldConfiguration } from './FormDesignerContext';
import type { ElementPath } from '../layouts/LayoutDesignerContext';
import { useCallback, useContext } from 'react';
import { Box, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import WebIcon from '@mui/icons-material/Web';
import { CanvasSlotContext, CanvasIdPrefixContext, type CanvasSlotRenderer } from '../layouts/LayoutDesignerCanvas';
import LayoutDesignerCanvas from '../layouts/LayoutDesignerCanvas';
import { useFormDesignerState } from './FormDesignerContext';
import { useLayoutsStore } from './LayoutsStore';
import FormDesignerFieldPreview from './FormDesignerFieldPreview';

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

// ── Slot item: either a field element or an embedded layout HID ───────

type SlotItem =
    | { type: 'field'; field: IFormDesignerFieldConfiguration }
    | { type: 'embedded'; hid: string; label: string };

// ── Slot with items (fields + embedded, sortable) ────────────────────

function SlotWithItems({ items, slotId }: {
    items: SlotItem[];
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
            {items.map((item, index) => (
                <Box key={item.type === 'field' ? item.field.id : item.hid}>
                    <SlotGapIndicator slotId={slotId} index={index} />
                    {item.type === 'field' ? (
                        <DraggableFieldInSlot field={item.field} slotId={slotId} index={index} />
                    ) : (
                        <DraggableEmbeddedInSlot hid={item.hid} label={item.label} slotId={slotId} index={index} />
                    )}
                </Box>
            ))}
            <SlotGapIndicator slotId={slotId} index={items.length} />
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
                <FormDesignerFieldPreview element={field} />
            </Box>
        </Box>
    );
}

// ── Individual draggable embedded layout inside a slot ────────────────

function DraggableEmbeddedInSlot({ hid, label, slotId, index }: {
    hid: string;
    label: string;
    slotId: string;
    index: number;
}) {
    const prefix = useContext(CanvasIdPrefixContext);
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `${prefix}slot-field:${slotId}:${hid}`,
        data: { type: 'slot-field', fieldId: hid, slotId, index },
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
            <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 0.5, p: 1 }}>
                <WebIcon sx={{ fontSize: 16, color: 'info.main' }} />
                <Typography variant="body2" sx={{ fontSize: '0.8rem', color: 'info.main' }}>
                    {label}
                </Typography>
                <Typography variant="caption" sx={{ color: 'text.disabled' }}>embedded</Typography>
            </Box>
        </Box>
    );
}

// ── Slot renderer hook (reusable for main + sub-layouts) ─────────────

export function useSlotRenderer(
    slotAssignments: Record<string, string[]>,
    elements: IFormDesignerFieldConfiguration[],
): CanvasSlotRenderer {
    const { getEmbeddedByHid } = useLayoutsStore();

    return useCallback((slotData, _path) => {
        const fieldIds = slotAssignments[slotData.id];
        if (!fieldIds || fieldIds.length === 0) {
            return <SlotDropTarget slotId={slotData.id} />;
        }

        const items: SlotItem[] = fieldIds
            .map((id): SlotItem | null => {
                if (id.startsWith('LayoutEmbedded')) {
                    const embedded = getEmbeddedByHid(id);
                    return { type: 'embedded', hid: id, label: embedded?.label ?? id };
                }
                const elem = elements.find(e => e.id === id);
                return elem ? { type: 'field', field: elem } : null;
            })
            .filter((item): item is SlotItem => item !== null);

        if (items.length === 0) {
            return <SlotDropTarget slotId={slotData.id} />;
        }

        return <SlotWithItems items={items} slotId={slotData.id} />;
    }, [slotAssignments, elements, getEmbeddedByHid]);
}

// ── Canvas wrapper that provides slot rendering ───────────────────────

export default function FormDesignerCanvas() {
    const { slotAssignments, elements } = useFormDesignerState();
    const renderSlot = useSlotRenderer(slotAssignments, elements);

    return (
        <CanvasSlotContext.Provider value={renderSlot}>
            <LayoutDesignerCanvas />
        </CanvasSlotContext.Provider>
    );
}
