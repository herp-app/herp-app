import type { IEntity, IField } from 'herp-types';
import { useMemo } from 'react';
import { Box, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import { useDraggable } from '@dnd-kit/core';
import { useElementPlacerState } from '../element-placer';
import type { IDisplayDesignerElement } from './types';

type Props = {
    entity: IEntity;
};

/** Left sidebar: lists every top-level entity field. Already-placed fields are dimmed but stay
 *  draggable for re-placing. No "create new field" tab — Display can only place existing fields.
 *  Default-widget editing happens in the right sidebar when a placed field is selected. */
export default function DisplayFieldsPanel({ entity }: Props) {
    const state = useElementPlacerState();
    const placedIds = useMemo(
        () => new Set(Object.values(state.slotAssignments).flat()),
        [state.slotAssignments],
    );

    const fields = useMemo(() => {
        const out: { schemaKey: string; field: IField }[] = [];
        const fieldsObj = entity.fields as Record<string, IField> | undefined;
        if (fieldsObj && typeof fieldsObj === 'object') {
            for (const key of Object.keys(fieldsObj)) {
                const f = fieldsObj[key];
                if (f && typeof f === 'object' && '_hid' in f) out.push({ schemaKey: key, field: f });
            }
        }
        return out.sort((a, b) => (a.field.label ?? a.field.name).localeCompare(b.field.label ?? b.field.name));
    }, [entity.fields]);

    return (
        <Box sx={{ p: 1 }}>
            <Typography variant="overline" sx={{ pl: 1 }}>Fields</Typography>
            <List dense>
                {fields.map(({ schemaKey, field }) => (
                    <FieldDragItem
                        key={field._hid.toString()}
                        field={field}
                        schemaKey={schemaKey}
                        placed={placedIds.has(schemaKey)}
                    />
                ))}
                {fields.length === 0 && (
                    <Typography variant="body2" sx={{ pl: 1, color: 'text.secondary' }}>
                        Entity has no fields.
                    </Typography>
                )}
            </List>
        </Box>
    );
}

function FieldDragItem({ field, schemaKey, placed }: { field: IField; schemaKey: string; placed: boolean }) {
    const dragData: { type: 'element'; element: IDisplayDesignerElement; label: string } = {
        type: 'element',
        // `id` is the schema key — used as the slot mapping fieldId AND as the value path
        // for runtime widget rendering (see FieldPreview / DisplayFieldsLayer).
        element: { id: schemaKey, fieldHid: field._hid.toString(), field },
        label: field.label ?? field.name,
    };
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
        id: `display-field:${field._hid.toString()}`,
        data: dragData,
    });

    return (
        <ListItemButton
            ref={setNodeRef}
            {...attributes}
            {...listeners}
            sx={{
                opacity: placed ? 0.4 : 1,
                cursor: 'grab',
                visibility: isDragging ? 'hidden' : 'visible',
            }}
        >
            <ListItemText
                primary={field.label ?? field.name}
                secondary={field.fieldType}
            />
        </ListItemButton>
    );
}
