import type { IField, IFieldMultiple, IFieldTypeInformation } from 'herp-types';
import { Button, Text } from "herp-ui";
import { Box, List, ListItemButton, ListItemText } from '@mui/material';
import CategoryIcon from '@mui/icons-material/Category';
import ListAltIcon from '@mui/icons-material/ListAlt';
import { useContext, useMemo, useState } from 'react';
import T, { useT } from '../../../../../components/translation/Translation';
import { Modal } from '../../../../../app/modal/Modal';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useChange, useDesignerSave } from '../save/DesignerSave';
import FieldEdit from '../field/FieldEdit';
import { FieldEditContext } from '../widget/WidgetChooser';
import btn from "../../../../../ui/buttons/buttonLayout.module.css";
import u from "../../../../../ui/layout/utils.module.css";

/**
 * Button + dialog for editing a FieldMultiple's items: a fieldType picker
 * plus a nested `<FieldEdit>` for the items field itself. Locking for the
 * items widget chooser is forwarded via `FieldEditContext.lockItemsWidgets`.
 *
 * Rendered inline by `FieldEdit` (NOT via `componentByPath` on the form) —
 * the previous form-widget integration synced a stale `items` snapshot back
 * through the parent's form atom, which kept overwriting the store on
 * every parent edit. The parent field is read from `FieldEditContext`;
 * type changes push `field:update` directly to DesignerSave.
 */
function ItemsChooserButton() {
    const ctx = useContext(FieldEditContext);
    const t = useT();
    const { pushChange } = useDesignerSave();
    const [open, setOpen] = useState(false);

    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    const allFieldTypes = fieldTypesQuery.data ?? [];
    // The host's type gate (inherited through FieldEditContext) narrows what
    // an items field may become — e.g. a dynamic document schema's
    // `allowedFieldTypes`. The CURRENT type stays visible even when the gate
    // would exclude it, so an existing choice never turns unreadable.
    const typeFilter = ctx?.fieldTypeFilter;
    const currentItemsType = ctx?.field?.fieldType === 'multiple'
        ? String(((ctx.field as IFieldMultiple).items as IField | undefined)?.fieldType ?? '')
        : '';
    const fieldTypes = useMemo(
        () => (typeFilter
            ? allFieldTypes.filter((ft) => ft.fieldType === currentItemsType || typeFilter(ft, 'items'))
            : allFieldTypes),
        [allFieldTypes, typeFilter, currentItemsType],
    );

    // Source items always from the live parent field in context; that field
    // already reflects pending DesignerSave changes (parent FieldEdit merges
    // useChange). Items hid is stable across type-switches.
    const items: IField | undefined = ctx?.field?.fieldType === 'multiple'
        ? (ctx.field as IFieldMultiple).items
        : undefined;
    const itemsHid = items ? String(items._hid) : undefined;

    // Live items — preloaded items + any pending change for the items hid.
    // Used for the button label and the type picker; the nested FieldEdit
    // does its own merge against `useChange` internally.
    const itemsChange = useChange('field', itemsHid ?? '');
    const liveItems = useMemo<IField | undefined>(() => {
        if (!items) return undefined;
        if (itemsChange?.kind !== 'update' && itemsChange?.kind !== 'create') return items;
        return { ...items, ...(itemsChange.data as Partial<IField>) } as IField;
    }, [items, itemsChange]);

    if (!ctx || !items || !itemsHid || !liveItems) {
        return null;
    }

    const currentTypeInfo = fieldTypes.find((ft) => ft.fieldType === liveItems.fieldType);

    const handleTypeChange = (newType: string) => {
        // Reset items to a clean snapshot for the new type. Identity (_hid /
        // name / bundle) and label/description are preserved; type-specific
        // config (defaultInputWidget, options, items, …) is dropped because
        // it likely doesn't apply to the new fieldType. Container types get
        // their structural slot seeded so downstream editors (FieldStructure
        // modal, FieldEnumeration items picker) find a real entry to
        // append into.
        const typeDefaults: Record<string, Partial<IField>> = {
            document: { fields: {} },
            block: { fields: {} },
            enumeration: { items: {} } as unknown as Partial<IField>,
        };
        pushChange({
            type: 'field',
            op: {
                kind: 'update',
                hid: itemsHid,
                data: {
                    _hid: items._hid,
                    type: 'field',
                    fieldType: newType,
                    bundle: liveItems.bundle,
                    name: liveItems.name,
                    label: liveItems.label,
                    description: liveItems.description,
                    optional: liveItems.optional,
                    ...(typeDefaults[newType] ?? {}),
                } as IField as unknown as { [k: string]: unknown },
            },
        });
    };

    return (
        <>
            {/* No outer caption — the caller (FieldEdit) wraps this button
                in a `LayoutFieldsetRaw` with an "Items" header. */}
            <Box sx={{ my: 1 }}>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<ListAltIcon />}
                    onClick={() => setOpen(true)}
                    fullWidth className={btn.startAligned}
                >
                    <T>Select Item Field</T>
                    {currentTypeInfo && (
                        <Text className={u.ml1} component="span" variant="caption" color="muted">
                            ({currentTypeInfo.label})
                        </Text>
                    )}
                </Button>
            </Box>

            <Modal
                open={open}
                label={t('Edit Item Field')}
                size="md"
                onApply={() => setOpen(false)}
                onClose={() => setOpen(false)}
            >
                <Box sx={{ p: 2 }}>
                    <ItemsFieldTypePicker
                        items={liveItems}
                        fieldTypes={fieldTypes}
                        onChange={handleTypeChange}
                    />
                    <FieldEdit
                        hid={itemsHid}
                        field={liveItems}
                        lockInputWidgets={ctx.lockItemsInputWidgets ?? false}
                        lockDisplayWidgets={ctx.lockItemsDisplayWidgets ?? false}
                    />
                </Box>
            </Modal>
        </>
    );
}

function ItemsFieldTypePicker({
    items, fieldTypes, onChange,
}: {
    items: IField;
    fieldTypes: IFieldTypeInformation[];
    onChange: (newType: string) => void;
}) {
    const t = useT();
    const [open, setOpen] = useState(false);
    const current = fieldTypes.find((ft) => ft.fieldType === items.fieldType);

    return (
        <Box sx={{ my: 1 }}>
            <Text className={`${u.block} ${u.mb05}`} variant="caption" color="muted">
                <T>Items field type</T>
            </Text>
            <Button
                variant="outlined"
                size="small"
                startIcon={<CategoryIcon />}
                onClick={() => setOpen(true)}
                fullWidth className={btn.startAligned}
            >
                {current?.label ?? items.fieldType}
            </Button>

            <Modal
                open={open}
                label={t('Select items field type')}
                size="xs"
                onApply={() => setOpen(false)}
                onClose={() => setOpen(false)}
            >
                <Box sx={{ p: 2 }}>
                    <List dense disablePadding>
                        {fieldTypes.map((ft) => (
                            <ListItemButton
                                key={ft.fieldType}
                                selected={ft.fieldType === items.fieldType}
                                onClick={() => { onChange(ft.fieldType); setOpen(false); }}
                                sx={{ borderRadius: 1, mb: 0.5 }}
                            >
                                <ListItemText primary={ft.label} secondary={ft.description} />
                            </ListItemButton>
                        ))}
                    </List>
                </Box>
            </Modal>
        </Box>
    );
}

export default ItemsChooserButton;
