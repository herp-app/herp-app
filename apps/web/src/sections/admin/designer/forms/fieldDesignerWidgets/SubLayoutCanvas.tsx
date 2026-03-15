import type { IFormDesignerFieldConfiguration } from '../FormDesigner2Context';
import type { ILayout2Region } from 'herp-types';
import { Box, Typography } from '@mui/material';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { getGap } from '../../../../../components/layout2/layout2Utils';
import {
    getElementKey,
    getElementData,
    type ElementPath,
} from '../../layouts2/LayoutDesigner2Context';
import FormDesignerFieldPreview2 from '../FormDesignerFieldPreview2';

type Props = {
    fieldHid: string;
    root: ILayout2Region;
    slotAssignments: Record<string, string[]>;
    elements: IFormDesignerFieldConfiguration[];
};

export default function SubLayoutCanvas({ fieldHid, root, slotAssignments, elements }: Props) {
    return (
        <Box sx={{ mt: 1, border: '1px dashed', borderColor: 'divider', borderRadius: 1, p: 1, minHeight: 48 }}>
            <SubRegion
                fieldHid={fieldHid}
                region={root}
                path={['root']}
                slotAssignments={slotAssignments}
                elements={elements}
            />
        </Box>
    );
}

function SubRegion({ fieldHid, region, path, slotAssignments, elements }: {
    fieldHid: string;
    region: ILayout2Region;
    path: ElementPath;
    slotAssignments: Record<string, string[]>;
    elements: IFormDesignerFieldConfiguration[];
}) {
    const { isOver, setNodeRef } = useDroppable({
        id: `sub:${fieldHid}:drop:${path.join('.')}`,
        data: { type: 'sub-region', fieldHid, path },
    });

    const gap = getGap(region.gap);
    const isGrid = region.layout === 'grid';
    const isEmpty = region.elements.length === 0;

    return (
        <Box
            ref={setNodeRef}
            sx={{
                ...(isEmpty ? {
                    border: '1px dashed',
                    borderColor: isOver ? 'primary.main' : 'grey.300',
                    borderRadius: 1,
                    p: 0.5,
                    minHeight: 36,
                } : {}),
                bgcolor: isOver ? 'action.hover' : 'transparent',
                transition: 'all 0.15s ease',
            }}
        >
            <Box sx={{
                display: isGrid ? 'grid' : 'flex',
                flexDirection: isGrid ? undefined : 'column',
                gridTemplateColumns: isGrid && region.columns
                    ? region.columns.map(c => `${c.span}fr`).join(' ')
                    : undefined,
                gap,
            }}>
                {region.elements.map((element, idx) => {
                    const key = getElementKey(element);
                    const data = getElementData(element);
                    const elementPath = [...path, 'elements', idx];

                    if (key === 'slot') {
                        const fieldIds = slotAssignments[data.id] ?? [];
                        const fields = fieldIds
                            .map(id => elements.find(e => e.id === id))
                            .filter((f): f is IFormDesignerFieldConfiguration => !!f);

                        return (
                            <SubSlotDrop
                                key={`${path.join('.')}.${idx}`}
                                fieldHid={fieldHid}
                                slotId={data.id}
                                fields={fields}
                            />
                        );
                    }

                    if (key === 'region') {
                        return (
                            <SubRegion
                                key={`${path.join('.')}.${idx}`}
                                fieldHid={fieldHid}
                                region={data}
                                path={[...elementPath, key]}
                                slotAssignments={slotAssignments}
                                elements={elements}
                            />
                        );
                    }

                    if (key === 'heading') {
                        return (
                            <Typography key={`${path.join('.')}.${idx}`} variant={`h${Math.min(data.props.level, 6)}` as any}>
                                {data.props.text}
                            </Typography>
                        );
                    }

                    return null;
                })}
            </Box>

            {isEmpty && (
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: 30, color: 'text.disabled', fontSize: '0.7rem' }}>
                    Drop fields here
                </Box>
            )}
        </Box>
    );
}

function SubSlotGapIndicator({ fieldHid, slotId, index }: { fieldHid: string; slotId: string; index: number }) {
    const { isOver, setNodeRef } = useDroppable({
        id: `sub:${fieldHid}:slot-gap:${slotId}:${index}`,
        data: { type: 'sub-slot-gap', fieldHid, slotId, index },
    });

    return (
        <Box
            ref={setNodeRef}
            sx={{
                height: isOver ? 3 : 0,
                mx: 0.5,
                bgcolor: isOver ? 'primary.main' : 'transparent',
                borderRadius: 1,
                transition: 'height 0.15s ease, background-color 0.15s ease',
            }}
        />
    );
}

function SubSlotDrop({ fieldHid, slotId, fields }: {
    fieldHid: string;
    slotId: string;
    fields: IFormDesignerFieldConfiguration[];
}) {
    const { isOver, setNodeRef } = useDroppable({
        id: `sub:${fieldHid}:slot:${slotId}`,
        data: { type: 'sub-slot', fieldHid, slotId },
    });

    if (fields.length > 0) {
        return (
            <Box ref={setNodeRef} sx={{
                border: '1px solid',
                borderColor: isOver ? 'primary.main' : 'divider',
                borderRadius: 1,
                transition: 'all 0.15s ease',
            }}>
                {fields.map((field, index) => (
                    <Box key={field.id}>
                        <SubSlotGapIndicator fieldHid={fieldHid} slotId={slotId} index={index} />
                        <DraggableSubSlotField
                            field={field}
                            fieldHid={fieldHid}
                            slotId={slotId}
                            index={index}
                        />
                    </Box>
                ))}
                <SubSlotGapIndicator fieldHid={fieldHid} slotId={slotId} index={fields.length} />
            </Box>
        );
    }

    return (
        <Box
            ref={setNodeRef}
            sx={{
                border: '2px dashed',
                borderColor: isOver ? 'primary.main' : 'grey.300',
                borderRadius: 1,
                p: 1,
                minHeight: 36,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: isOver ? 'action.hover' : 'transparent',
                transition: 'all 0.15s ease',
            }}
        >
            <Typography variant="caption" sx={{ color: 'text.disabled' }}>
                Drop field here
            </Typography>
        </Box>
    );
}

function DraggableSubSlotField({ field, fieldHid, slotId, index }: {
    field: IFormDesignerFieldConfiguration;
    fieldHid: string;
    slotId: string;
    index: number;
}) {
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `sub-slot-field:${fieldHid}:${slotId}:${field.id}`,
        data: { type: 'sub-slot-field', fieldId: field.id, fieldHid, slotId, index },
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
                <DragIndicatorIcon sx={{ fontSize: 14 }} />
            </Box>
            <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                <FormDesignerFieldPreview2 element={field} />
            </Box>
        </Box>
    );
}
