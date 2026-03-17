import type { IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import type { IFieldMultiple } from 'herp-types';
import { useContext } from 'react';
import { Box, Card, CardContent, FormHelperText, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import RepeatIcon from '@mui/icons-material/Repeat';
import { useFormDesignerState } from '../FormDesignerContext';
import { CanvasIdPrefixContext } from '../../layouts/LayoutDesignerCanvas';
import FormDesignerFieldPreview from '../FormDesignerFieldPreview';

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldMultiple>;
};

export default function FieldMultipleDesignerWidget({ element }: Props) {
    const field = element.configuration;
    const fieldHid = field._hid.toString();
    const { subSlotAssignments, elements } = useFormDesignerState();
    const prefix = useContext(CanvasIdPrefixContext);

    // Find the items child field via subSlotAssignments
    const itemsSlot = subSlotAssignments[fieldHid]?.['items'];
    const itemsFieldId = itemsSlot?.[0];
    const itemsElement = itemsFieldId
        ? elements.find(e => e.id === itemsFieldId)
        : undefined;

    return (
        <Card variant="outlined">
            <CardContent sx={{ pb: '8px !important' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.5 }}>
                    <RepeatIcon fontSize="small" sx={{ color: 'text.secondary' }} />
                    <Typography variant="subtitle2">{field.label}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary', ml: 'auto' }}>
                        Multiple
                    </Typography>
                </Box>
                {field.description && (
                    <FormHelperText sx={{ ml: 0, mb: 1 }}>{field.description}</FormHelperText>
                )}

                {/* Items field drop zone / preview */}
                {itemsElement ? (
                    <ItemsFieldPreview
                        element={itemsElement}
                        fieldHid={fieldHid}
                        prefix={prefix}
                    />
                ) : (
                    <ItemsDropZone fieldHid={fieldHid} prefix={prefix} />
                )}
            </CardContent>
        </Card>
    );
}

// ── Empty drop zone for items field ──────────────────────────────────

function ItemsDropZone({ fieldHid, prefix }: { fieldHid: string; prefix: string }) {
    const { isOver, setNodeRef } = useDroppable({
        id: `${prefix}sub:${fieldHid}:slot:items`,
        data: { type: 'slot', slotId: 'items' },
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
                Drop a field type here to define array items
            </Typography>
        </Box>
    );
}

// ── Preview of the items field with drag handle ──────────────────────

function ItemsFieldPreview({ element, fieldHid, prefix }: {
    element: IFormDesignerFieldConfiguration;
    fieldHid: string;
    prefix: string;
}) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `${prefix}sub:${fieldHid}:slot-field:items:${element.id}`,
        data: { type: 'sub-slot-field', fieldId: element.id, fieldHid, slotId: 'items', index: 0 },
    });

    return (
        <Box
            sx={{
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 1,
                opacity: isDragging ? 0.3 : 1,
                transition: 'opacity 0.15s ease',
            }}
        >
            <Box
                ref={setNodeRef}
                sx={{ display: 'flex', alignItems: 'stretch' }}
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
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <FormDesignerFieldPreview element={element} />
                </Box>
            </Box>
        </Box>
    );
}
