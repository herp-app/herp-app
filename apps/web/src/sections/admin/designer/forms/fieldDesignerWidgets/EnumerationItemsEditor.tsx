import type { IFieldsInputWidgetProps } from 'herp-types';
import { useState, useCallback } from 'react';
import { Box, IconButton, TextField, Typography, InputAdornment } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import {
    DndContext,
    closestCenter,
    KeyboardSensor,
    PointerSensor,
    useSensor,
    useSensors,
} from '@dnd-kit/core';
import type { DragEndEvent } from '@dnd-kit/core';
import {
    SortableContext,
    sortableKeyboardCoordinates,
    useSortable,
    verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import T from '../../../../../components/translation/Translation';

type ItemsValue = Record<string, string>;

/**
 * Custom editor for enumeration field items (key→label pairs).
 * Supports add, inline rename, reorder (drag), and delete.
 */
export default function EnumerationItemsEditor(props: IFieldsInputWidgetProps<ItemsValue>) {
    const { value, onChange, field } = props;
    const items = value ?? {};
    const [newLabel, setNewLabel] = useState('');

    const entries = Object.entries(items);

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
    );

    const emitChange = useCallback((next: ItemsValue) => {
        onChange(next);
    }, [onChange]);

    const handleAdd = useCallback(() => {
        const label = newLabel.trim();
        if (!label) return;
        // Generate a key from the label (snake_case-ish, deduplicated)
        let key = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
        if (!key) key = 'item';
        let finalKey = key;
        let i = 1;
        while (items[finalKey] !== undefined) {
            finalKey = `${key}_${i++}`;
        }
        emitChange({ ...items, [finalKey]: label });
        setNewLabel('');
    }, [newLabel, items, emitChange]);

    const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleAdd();
        }
    }, [handleAdd]);

    const handleRename = useCallback((key: string, newLabel: string) => {
        emitChange({ ...items, [key]: newLabel });
    }, [items, emitChange]);

    const handleDelete = useCallback((key: string) => {
        const next = { ...items };
        delete next[key];
        emitChange(next);
    }, [items, emitChange]);

    const handleDragEnd = useCallback((event: DragEndEvent) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;

        const oldIndex = entries.findIndex(([k]) => k === active.id);
        const newIndex = entries.findIndex(([k]) => k === over.id);
        if (oldIndex === -1 || newIndex === -1) return;

        const reordered = [...entries];
        const [moved] = reordered.splice(oldIndex, 1);
        reordered.splice(newIndex, 0, moved);

        emitChange(Object.fromEntries(reordered));
    }, [entries, emitChange]);

    return (
        <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                <T>{field.label}</T>
            </Typography>

            {/* Item list with drag-sort */}
            <DndContext
                sensors={sensors}
                collisionDetection={closestCenter}
                onDragEnd={handleDragEnd}
            >
                <SortableContext items={entries.map(([k]) => k)} strategy={verticalListSortingStrategy}>
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mb: 1 }}>
                        {entries.map(([key, label]) => (
                            <SortableItem
                                key={key}
                                itemKey={key}
                                label={label}
                                onRename={handleRename}
                                onDelete={handleDelete}
                            />
                        ))}
                    </Box>
                </SortableContext>
            </DndContext>

            {entries.length === 0 && (
                <Typography variant="body2" sx={{ color: 'text.secondary', mb: 1, fontStyle: 'italic' }}>
                    <T>No items yet</T>
                </Typography>
            )}

            {/* Add new item */}
            <TextField
                size="small"
                fullWidth
                placeholder="Add item..."
                value={newLabel}
                onChange={e => setNewLabel(e.target.value)}
                onKeyDown={handleKeyDown}
                slotProps={{
                    input: {
                        endAdornment: (
                            <InputAdornment position="end">
                                <IconButton size="small" onClick={handleAdd} disabled={!newLabel.trim()}>
                                    <AddIcon fontSize="small" />
                                </IconButton>
                            </InputAdornment>
                        ),
                    },
                }}
            />
        </Box>
    );
}

// ── Sortable Item ────────────────────────────────────────────────────

function SortableItem({ itemKey, label, onRename, onDelete }: {
    itemKey: string;
    label: string;
    onRename: (key: string, newLabel: string) => void;
    onDelete: (key: string) => void;
}) {
    const {
        attributes,
        listeners,
        setNodeRef,
        transform,
        transition,
        isDragging,
    } = useSortable({ id: itemKey });

    const style = {
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.5 : 1,
    };

    return (
        <Box
            ref={setNodeRef}
            style={style}
            sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                bgcolor: 'background.paper',
                border: 1,
                borderColor: 'divider',
                borderRadius: 1,
                pr: 0.5,
            }}
        >
            <Box
                {...attributes}
                {...listeners}
                sx={{ display: 'flex', alignItems: 'center', cursor: 'grab', color: 'text.disabled', px: 0.5 }}
            >
                <DragIndicatorIcon fontSize="small" />
            </Box>
            <TextField
                size="small"
                variant="standard"
                fullWidth
                value={label}
                onChange={e => onRename(itemKey, e.target.value)}
                slotProps={{ input: { disableUnderline: true, sx: { fontSize: '0.875rem' } } }}
            />
            <Typography variant="caption" sx={{ color: 'text.disabled', whiteSpace: 'nowrap', mr: 0.5 }}>
                {itemKey}
            </Typography>
            <IconButton size="small" onClick={() => onDelete(itemKey)} sx={{ color: 'text.secondary' }}>
                <DeleteIcon fontSize="small" />
            </IconButton>
        </Box>
    );
}
