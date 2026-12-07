import type { EnumerationItemsHolder, IEnumerationItem, IField, IView } from 'herp-types';
import { Button, Icon, IconButton, Text, TextField } from "herp-ui";
import { enumerationItems } from 'herp-types';
import { useCallback, useMemo } from 'react';
import T from '../../../../../components/translation/Translation';
import { SortableList } from '../../_shared/SortableList';
import { useFieldResolver } from '../../_shared/field/FieldResolver';
import { getHid } from '../../../../../utils/helper';
import { labelToKey } from '../../_shared/labelToKey';
import u from "../../../../../ui/layout/utils.module.css";
import panel from '../../_shared/panel/DesignerPanel.module.css';

/**
 * @file Editor of the kanban columns: the labels of the column-driver enumeration's items, in order.
 * Each row carries its whole item document, so it keeps its other fields (colour, icon) when its
 * label changes, its key follows the label, or it moves. Built on herp-ui (handover 10.10).
 */

/** A column: its key and its item document. */
type Entry = [string, IEnumerationItem];

/**
 * Editor for the kanban column-driver enum field's `items` map. Each
 * entry is a draggable row with a label input and a remove button.
 * Keys are derived from the label as camelCase (`To do` → `toDo`) so
 * the user only needs to type a label. The field is written back via
 * the DesignerStore so the diff produces a single `field:update` /
 * `field:create` per save.
 */
export function KanbanColumnItemsEditor({
    view, onViewTypeChange,
}: {
    view: IView;
    onViewTypeChange: (next: IView['viewType']) => void;
}) {
    const resolver = useFieldResolver();
    // The kanban column-driver lives at two parallel addresses on the
    // edited view: `viewType.kanban.columns` (the runtime reads items
    // from here) and `entity.fields[<name>]` (the runtime resolves the
    // column → entity-field mapping via this). Prefer whichever is the
    // freshest populated object so edits round-trip cleanly.
    const kanbanField = view.viewType?.kanban?.columns as unknown;
    const fieldHid = getHid(kanbanField);

    const field = useMemo<IField | undefined>(() => {
        if (kanbanField && typeof kanbanField === 'object') return kanbanField as IField;
        if (!fieldHid) return undefined;
        const entityFields = view.entity?.fields as Record<string, IField> | undefined;
        if (entityFields) {
            for (const f of Object.values(entityFields)) {
                if (f && getHid((f as { _hid?: unknown })._hid) === fieldHid) return f;
            }
        }
        return undefined;
    }, [kanbanField, fieldHid, view.entity]);

    // Both item shapes read as documents; the editor edits their labels and keeps their other fields.
    const entries = useMemo<Entry[]>(
        () => Object.entries(enumerationItems(field as EnumerationItemsHolder | undefined)),
        [field],
    );

    const updateItems = useCallback((nextEntries: Entry[]) => {
        if (!field) return;
        const nextItems: Record<string, IEnumerationItem> = {};
        for (const [k, item] of nextEntries) nextItems[k] = item;
        // The column field is required (every row lands in some column)
        // and the convention is "first item = default". Re-pin
        // `defaultValue` to the first key on every edit so reorders /
        // removes / renames don't leave it pointing at a stale key.
        const firstKey = nextEntries[0]?.[0];
        const updatedField = {
            ...field,
            items: nextItems,
            ...(firstKey ? { defaultValue: firstKey } : { defaultValue: undefined }),
        } as IField;
        // Two writes: (1) the change-set picks up the field via the
        // resolver as a `field:create`/`field:update`; (2) the
        // viewType's `kanban.columns` embed is replaced so the preview
        // re-renders against the new items immediately (without
        // waiting for a save round-trip).
        if (resolver) resolver.setField(updatedField);
        const kanban = view.viewType?.kanban;
        if (kanban) {
            onViewTypeChange({
                ...view.viewType,
                kanban: {
                    ...kanban,
                    columns: updatedField as unknown as NonNullable<IView['viewType']['kanban']>['columns'],
                } as NonNullable<IView['viewType']['kanban']>,
            });
        }
    }, [field, resolver, view.viewType, onViewTypeChange]);

    const handleReorder = (nextEntries: Entry[]) => updateItems(nextEntries);
    const handleRename = (oldKey: string, label: string) => {
        const next = entries.map(([k, item]): Entry => k === oldKey ? [k, { ...item, label }] : [k, item]);
        updateItems(next);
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
        // The item document moves to the new key with all its fields.
        const next = entries.map(([k, item]): Entry => k === oldKey ? [finalKey, item] : [k, item]);
        updateItems(next);
    };
    const handleRemove = (key: string) => {
        updateItems(entries.filter(([k]) => k !== key));
    };
    const handleAdd = () => {
        const base = 'newColumn';
        let key = base;
        let n = 2;
        while (entries.some(([k]) => k === key)) key = `${base}${n++}`;
        updateItems([...entries, [key, { label: 'New column' }]]);
    };

    return (
        <div>
            <div className={panel.spaceBetween}>
                <Text variant="caption" color="muted">
                    <T>Each entry becomes a kanban column. Keys auto-derive from the label.</T>
                </Text>
                <Button size="small" startIcon={<Icon name="add" size="md" />} onClick={handleAdd}>
                    <T>Add</T>
                </Button>
            </div>
            {entries.length === 0 ? (
                <Text className={`${u.block} ${u.mt1}`} variant="caption" color="muted">
                    <T>No columns yet.</T>
                </Text>
            ) : (
                <div className={panel.sortableList}>
                    <SortableList
                        items={entries}
                        getId={([key]) => key}
                        onReorder={handleReorder}
                        renderItem={([key, { label }], _i, dragHandleProps, rowProps) => (
                            <div ref={rowProps.ref} style={rowProps.style} className={panel.sortableRow}>
                                <span {...dragHandleProps} className={panel.dragHandle}>
                                    <Icon name="drag_indicator" size="md" />
                                </span>
                                <TextField
                                    size="small"
                                    className={panel.rowGrow}
                                    label={<T>Label</T>}
                                    value={label ?? ''}
                                    onValueChange={(value) => handleRename(key, value)}
                                    onBlur={(e) => handleKeyBlur(key, e.currentTarget.value)}
                                    helperText={key}
                                />
                                <IconButton size="small" aria-label="Remove column" onClick={() => handleRemove(key)}>
                                    <Icon name="close" size="md" />
                                </IconButton>
                            </div>
                        )}
                    />
                </div>
            )}
        </div>
    );
}
