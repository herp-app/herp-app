import type { IFieldEnumeration } from 'herp-types';
import { Box, Button, IconButton, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import { useContext, useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import { SortableList } from '../SortableList';
import { labelToKey } from '../labelToKey';
import { useFieldUpdater } from '../field/useFieldUpdater';
import { FieldEditContext } from '../widget/WidgetChooserButton';

/**
 * Inline editor for a `FieldEnumeration`'s `items` map (key → label).
 *
 * Rendered by `FieldEdit` outside the property `<Form>` — `items` is
 * intentionally excluded from `ALLOWED_FIELDS_INPUT` because hosting it
 * as a form-widget override syncs a stale snapshot back through the
 * parent's form atom, which then clobbers later edits on every
 * unrelated property change. Same architectural fix as the
 * `ItemsChooserButton` / `ManageStructureButton` pattern.
 *
 * Source of truth: the live-merged enumeration field from
 * `FieldEditContext`. On every edit we push a full `field:update`
 * snapshot via `useFieldUpdater` — DesignerSave stores snapshots, so
 * the next push for the same hid replaces the previous one.
 *
 * Default-value pinning: the convention is "first item = default". Re-
 * pinning `defaultValue` to the first key on every edit so reorders /
 * removes / renames don't leave it pointing at a stale key. Empty list
 * clears the default. Matches the kanban column-driver behaviour.
 */
export default function EnumerationItemsEditor() {
    const ctx = useContext(FieldEditContext);
    const pushFieldUpdate = useFieldUpdater();

    const field = ctx?.field?.fieldType === 'enumeration'
        ? (ctx.field as IFieldEnumeration)
        : undefined;

    const items: Record<string, string> = useMemo(() => {
        const raw = field?.items;
        if (raw && typeof raw === 'object') return raw as Record<string, string>;
        return {};
    }, [field]);

    const entries = useMemo(() => Object.entries(items), [items]);

    if (!field) return null;

    const writeItems = (nextEntries: Array<[string, string]>) => {
        const nextItems: Record<string, string> = {};
        for (const [k, v] of nextEntries) nextItems[k] = v;
        const firstKey = nextEntries[0]?.[0];
        pushFieldUpdate(field, {
            items: nextItems,
            defaultValue: firstKey ?? undefined,
        } as Partial<IFieldEnumeration>);
    };

    const handleReorder = (nextEntries: Array<[string, string]>) => writeItems(nextEntries);
    const handleRename = (oldKey: string, label: string) => {
        // Label-only edit on the existing key — key rotation happens on
        // blur (see handleKeyBlur) so the user can type freely without
        // the key flickering after each keystroke.
        writeItems(entries.map(([k, v]): [string, string] => k === oldKey ? [k, label] : [k, v]));
    };
    const handleKeyBlur = (oldKey: string, label: string) => {
        const candidate = labelToKey(label);
        if (!candidate || candidate === oldKey) return;
        // Avoid collisions with other keys.
        let finalKey = candidate;
        let n = 2;
        while (entries.some(([k]) => k !== oldKey && k === finalKey)) {
            finalKey = `${candidate}${n++}`;
        }
        writeItems(entries.map(([k, v]): [string, string] => k === oldKey ? [finalKey, v] : [k, v]));
    };
    const handleRemove = (key: string) => {
        writeItems(entries.filter(([k]) => k !== key));
    };
    const handleAdd = () => {
        const base = 'newItem';
        let key = base;
        let n = 2;
        while (entries.some(([k]) => k === key)) key = `${base}${n++}`;
        writeItems([...entries, [key, 'New item']]);
    };

    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="caption" color="text.secondary">
                    <T>Each entry is one enumeration value. Keys auto-derive from the label; first item is the default.</T>
                </Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={handleAdd}>
                    <T>Add</T>
                </Button>
            </Box>
            {entries.length === 0 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                    <T>No items yet.</T>
                </Typography>
            ) : (
                <Stack spacing={0.75} sx={{ mt: 1 }}>
                    <SortableList
                        items={entries}
                        getId={([key]) => key}
                        onReorder={handleReorder}
                        renderItem={([key, label], _i, dragHandleProps, rowProps) => (
                            <Box
                                ref={rowProps.ref}
                                style={rowProps.style}
                                sx={{
                                    display: 'flex', alignItems: 'center', gap: 0.5,
                                    py: 0.5,
                                }}
                            >
                                <Box
                                    component="span"
                                    {...dragHandleProps}
                                    sx={{
                                        display: 'flex', alignItems: 'center',
                                        color: 'text.secondary',
                                        cursor: 'grab',
                                        '&:active': { cursor: 'grabbing' },
                                    }}
                                >
                                    <DragIndicatorIcon fontSize="small" />
                                </Box>
                                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                                    <TextField
                                        variant="outlined"
                                        size="small"
                                        fullWidth
                                        label={<T>Label</T>}
                                        value={label}
                                        onChange={(e) => handleRename(key, e.target.value)}
                                        onBlur={(e) => handleKeyBlur(key, e.target.value)}
                                        helperText={key}
                                        FormHelperTextProps={{ sx: { mx: 0.5 } }}
                                    />
                                </Box>
                                <IconButton size="small" onClick={() => handleRemove(key)}>
                                    <CloseIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        )}
                    />
                </Stack>
            )}
        </Box>
    );
}
