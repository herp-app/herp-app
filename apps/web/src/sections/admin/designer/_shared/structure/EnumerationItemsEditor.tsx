import type { IEnumerationItem, IFieldEnumeration, ISchema, IValues } from 'herp-types';
import { enumerationItems } from 'herp-types';
import { Button, Icon, IconButton, TextField } from 'herp-ui';
import { useContext, useMemo, useRef } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import { SortableList } from '../SortableList';
import { labelToKey } from '../labelToKey';
import { useFieldUpdater } from '../field/useFieldUpdater';
import { FieldEditContext } from '../widget/WidgetChooser';
import styles from './EnumerationItemsEditor.module.css';

/**
 * @file Inline editor for a `FieldEnumeration`'s `items`: one row per item with its label (the key
 * derives from it) and, in a small `<Form>`, its colour (an accent key of the herp palette, shown as
 * chips and dots) and its icon (the icon picker). Items are written as documents `{ label, color,
 * icon }`; an item read in the label shorthand becomes a document on the first edit, other fields
 * of a document (from a list, later extensions) are kept.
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

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';
/** FieldStringIcon — the icon-name picker widget. */
const ICON_WIDGET = 'FieldWidgetType.67ce1a01b3f4e7a1c0d5e001';

/** The herp accent palette (designer, 2026-11-09: item colours come from the palette only). */
const ACCENT_ITEMS: Record<string, IEnumerationItem> = {
    primary: { label: 'Blue', color: 'primary' },
    secondary: { label: 'Purple', color: 'secondary' },
    indigo: { label: 'Indigo', color: 'indigo' },
    teal: { label: 'Teal', color: 'teal' },
    green: { label: 'Green', color: 'green' },
    amber: { label: 'Orange', color: 'amber' },
    red: { label: 'Red', color: 'red' },
    pink: { label: 'Pink', color: 'pink' },
    brown: { label: 'Brown', color: 'brown' },
    grey: { label: 'Grey', color: 'grey' },
};

/** Fixed hids of the row form's synthetic fields (no record behind them). */
const ITEM_SCHEMA: ISchema = {
    color: {
        _hid: 'Field__enumeration.6af1e0000000000000000001',
        type: 'field', fieldType: 'enumeration', bundle: BUNDLE,
        name: 'color', label: 'Color', optional: true,
        items: ACCENT_ITEMS,
    } as unknown as ISchema[string],
    icon: {
        _hid: 'Field__string.6af1e0000000000000000002',
        type: 'field', fieldType: 'string', bundle: BUNDLE,
        name: 'icon', label: 'Icon', optional: true,
        defaultInputWidget: { widgetType: ICON_WIDGET },
    } as unknown as ISchema[string],
};

/** The pickers stay plain widgets, without a Static/Dynamic toggle. */
const ITEM_OVERRIDES: IFormOverrides = {
    dataInputByPath: [
        [/^color$/, { allowDataInput: false }],
        [/^icon$/, { allowDataInput: false }],
    ],
};

type Entry = [string, IEnumerationItem];

/** Colour and icon of one item, in a small Form over a fixed schema. */
function ItemPresentationForm({ itemKey, item, onChange }: { itemKey: string; item: IEnumerationItem; onChange: (next: { color?: string; icon?: string }) => void }) {
    const actionRef = useRef<FormActionRef>(null);
    const values = useMemo<IValues>(() => ({
        _hid: `__EnumerationItem__${itemKey}` as unknown as IValues['_hid'],
        color: item.color ?? '',
        icon: item.icon ?? '',
    } as unknown as IValues), [itemKey, item.color, item.icon]);

    return <Form
        hid={`enumerationItem-${itemKey}`}
        name="enumerationItem"
        schema={ITEM_SCHEMA}
        values={values}
        actionRef={actionRef}
        overrides={ITEM_OVERRIDES}
        // Editor-internal: publishes no data context.
        publishContext={false}
        onChange={(next) => {
            const color = typeof next.color === 'string' && next.color ? next.color : undefined;
            const icon = typeof next.icon === 'string' && next.icon ? next.icon : undefined;
            if (color === item.color && icon === item.icon) return;
            onChange({ color, icon });
        }}
    />;
}

export default function EnumerationItemsEditor() {
    const t = useT();
    const ctx = useContext(FieldEditContext);
    const pushFieldUpdate = useFieldUpdater();

    const field = ctx?.field?.fieldType === 'enumeration'
        ? (ctx.field as IFieldEnumeration)
        : undefined;

    // Both shapes read as documents; a shorthand item becomes a document on the first write.
    const entries: Entry[] = useMemo(() => Object.entries(enumerationItems(field)), [field]);

    if (!field) return null;

    const writeItems = (nextEntries: Entry[]) => {
        const nextItems: Record<string, IEnumerationItem> = {};
        for (const [k, item] of nextEntries) {
            // Cleared colour / icon leave the document, other fields stay.
            const clean: IEnumerationItem = { ...item };
            if (!clean.color) delete clean.color;
            if (!clean.icon) delete clean.icon;
            nextItems[k] = clean;
        }
        const firstKey = nextEntries[0]?.[0];
        pushFieldUpdate(field, {
            items: nextItems,
            defaultValue: firstKey ?? undefined,
        } as Partial<IFieldEnumeration>);
    };

    const update = (key: string, patch: Partial<IEnumerationItem>) =>
        writeItems(entries.map(([k, item]): Entry => k === key ? [k, { ...item, ...patch }] : [k, item]));

    const handleReorder = (nextEntries: Entry[]) => writeItems(nextEntries);
    const handleKeyBlur = (oldKey: string, label: string) => {
        // Label-only edits keep the key while typing; the key follows the label on blur.
        const candidate = labelToKey(label);
        if (!candidate || candidate === oldKey) return;
        // Avoid collisions with other keys.
        let finalKey = candidate;
        let n = 2;
        while (entries.some(([k]) => k !== oldKey && k === finalKey)) {
            finalKey = `${candidate}${n++}`;
        }
        writeItems(entries.map(([k, item]): Entry => k === oldKey ? [finalKey, item] : [k, item]));
    };
    const handleRemove = (key: string) => {
        writeItems(entries.filter(([k]) => k !== key));
    };
    const handleAdd = () => {
        const base = 'newItem';
        let key = base;
        let n = 2;
        while (entries.some(([k]) => k === key)) key = `${base}${n++}`;
        writeItems([...entries, [key, { label: 'New item' }]]);
    };

    return (
        <div className={styles.root}>
            <div className={styles.head}>
                <span className={styles.hint}>
                    <T>Each entry is one enumeration value. Keys auto-derive from the label; first item is the default.</T>
                </span>
                <Button size="small" startIcon={<Icon name="add" size="md" />} onClick={handleAdd}>
                    <T>Add</T>
                </Button>
            </div>
            {entries.length === 0 ? (
                <span className={styles.hint}><T>No items yet.</T></span>
            ) : (
                <div className={styles.list}>
                    <SortableList
                        items={entries}
                        getId={([key]) => key}
                        onReorder={handleReorder}
                        renderItem={([key, item], _i, dragHandleProps, rowProps) => (
                            <div ref={rowProps.ref} style={rowProps.style} className={styles.row}>
                                <span {...dragHandleProps} className={styles.handle}>
                                    <Icon name="drag_indicator" size="md" />
                                </span>
                                <div className={styles.fields}>
                                    <TextField
                                        size="small"
                                        label={t('Label')}
                                        value={item.label}
                                        onValueChange={(label) => update(key, { label })}
                                        onBlur={(e) => handleKeyBlur(key, e.target.value)}
                                        helperText={key}
                                    />
                                    <ItemPresentationForm itemKey={key} item={item} onChange={(patch) => update(key, patch)} />
                                </div>
                                <IconButton size="small" aria-label={t('Remove')} onClick={() => handleRemove(key)}>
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
