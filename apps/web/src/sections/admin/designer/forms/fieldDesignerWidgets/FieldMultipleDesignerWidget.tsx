import type { IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import type { IFieldDocument, IFieldMultiple } from 'herp-types';
import React, { useCallback, useContext, useMemo, useState } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { Box, Card, CardContent, FormHelperText, IconButton, Tooltip, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import RepeatIcon from '@mui/icons-material/Repeat';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { useFormDesignerState } from '../FormDesignerContext';
import { CanvasIdPrefixContext } from '../../layouts/LayoutDesignerCanvas';
import FormDesignerFieldPreview from '../FormDesignerFieldPreview';
import MultipleFieldPreview from '../../../../../components/fields/MultipleFieldPreview';

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldMultiple>;
};

type ViewMode = 'design' | 'preview';

export default function FieldMultipleDesignerWidget({ element }: Props) {
    const field = element.configuration;
    const fieldHid = field._hid.toString();
    const { subSlotAssignments, elements } = useFormDesignerState();
    const prefix = useContext(CanvasIdPrefixContext);
    const [viewMode, setViewMode] = useState<ViewMode>('design');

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
                    <Box sx={{ ml: 'auto', display: 'flex', alignItems: 'center', gap: 0.25 }}>
                        <Typography variant="caption" sx={{ color: 'text.secondary', mr: 0.5 }}>
                            Multiple
                        </Typography>
                        {itemsElement && (
                            <Tooltip title={viewMode === 'design' ? 'Preview' : 'Design'}>
                                <IconButton
                                    size="small"
                                    onClick={(e) => { e.stopPropagation(); setViewMode(v => v === 'design' ? 'preview' : 'design'); }}
                                    sx={{ p: 0.25 }}
                                >
                                    {viewMode === 'design'
                                        ? <VisibilityIcon sx={{ fontSize: 16 }} />
                                        : <EditIcon sx={{ fontSize: 16 }} />
                                    }
                                </IconButton>
                            </Tooltip>
                        )}
                    </Box>
                </Box>
                {field.description && (
                    <FormHelperText sx={{ ml: 0, mb: 1 }}>{field.description}</FormHelperText>
                )}

                {viewMode === 'design' ? (
                    itemsElement ? (
                        <ItemsFieldPreview
                            element={itemsElement}
                            fieldHid={fieldHid}
                            prefix={prefix}
                        />
                    ) : (
                        <ItemsDropZone fieldHid={fieldHid} prefix={prefix} />
                    )
                ) : (
                    itemsElement && (
                        <SafeUnmountWrapper>
                            <CanvasMultiplePreview element={element} itemsElement={itemsElement} />
                        </SafeUnmountWrapper>
                    )
                )}
            </CardContent>
        </Card>
    );
}

// ── Safe unmount wrapper: patches removeChild to handle nodes moved by MUI Masonry ──

function SafeUnmountWrapper({ children }: { children: React.ReactNode }) {
    const patchRef = useCallback((node: HTMLDivElement | null) => {
        if (!node || (node as any).__patched) return;
        (node as any).__patched = true;
        const original = node.removeChild.bind(node);
        node.removeChild = function <T extends Node>(child: T): T {
            if (child.parentNode !== node) {
                // Node was moved by third-party DOM manipulation (e.g., MUI Masonry).
                // Skip removal — it will be cleaned up when its actual parent is removed.
                return child;
            }
            return original(child);
        };
    }, []);

    return <div ref={patchRef}>{children}</div>;
}

// ── Widget preview using shared MultipleFieldPreview ─────────────────

function CanvasMultiplePreview({ element, itemsElement }: {
    element: IFormDesignerFieldConfiguration<IFieldMultiple>;
    itemsElement: IFormDesignerFieldConfiguration;
}) {
    const { widgets, elements } = useFormDesignerState();
    const widget = widgets[`${element.id}:input`] ?? element.configuration.defaultInputWidget;

    // Reconstruct document/block `fields` from designer child elements.
    // resolveElementWithParent only runs at save time, so fields isn't populated during editing.
    // Use getUntrackedObject throughout to avoid react-tracked proxy issues with spreading.
    const resolvedItemsField = useMemo(() => {
        const itemsConfig = getUntrackedObject(itemsElement.configuration) ?? itemsElement.configuration;
        if (itemsConfig.fieldType === 'document' || itemsConfig.fieldType === 'block') {
            const itemsHid = itemsConfig._hid.toString();
            const children = elements.filter(
                e => e.parent === itemsElement.id || e.parent === itemsHid,
            );
            if (children.length > 0) {
                const fields: IFieldDocument['fields'] = {};
                for (const child of children) {
                    const childConfig = getUntrackedObject(child.configuration) ?? child.configuration;
                    fields[childConfig.name] = childConfig;
                }
                return { ...itemsConfig, fields } as typeof itemsConfig;
            }
        }
        return itemsConfig;
    }, [itemsElement, elements]);

    return (
        <MultipleFieldPreview
            field={element.configuration}
            itemsField={resolvedItemsField}
            widget={widget}
        />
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
