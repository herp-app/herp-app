import type { IField, IFieldMultiple, IFieldsInputWidgetProps, IFieldTypeInformation } from 'herp-types';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, List, ListItemButton, ListItemText, Typography } from '@mui/material';
import CategoryIcon from '@mui/icons-material/Category';
import CloseIcon from '@mui/icons-material/Close';
import ListAltIcon from '@mui/icons-material/ListAlt';
import { useContext, useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { useChange, useDesignerSave } from '../save/DesignerSave';
import FieldEdit from '../field/FieldEdit';
import { FieldEditContext } from '../widget/WidgetChooserButton';

/**
 * Form-widget for the `items` schema path of a multiple field. Renders a
 * single button styled like the widget chooser; click opens a Dialog
 * containing an items-fieldType picker plus a nested `<FieldEdit>` for the
 * items field itself. Locking for the items widget chooser is forwarded
 * via `FieldEditContext.lockItemsWidgets`.
 */
function ItemsChooserButton(props: IFieldsInputWidgetProps<unknown>) {
    const { field: settingsField } = props;
    const ctx = useContext(FieldEditContext);
    const { pushChange } = useDesignerSave();
    const [open, setOpen] = useState(false);

    const fieldTypesQuery = useConfiguration<IFieldTypeInformation[]>('/fields/types');
    const fieldTypes = fieldTypesQuery.data ?? [];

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
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{settingsField.label}</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<ListAltIcon />}
                    onClick={() => setOpen(true)}
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    <T>Select Item Field</T>
                    {currentTypeInfo && (
                        <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>
                            ({currentTypeInfo.label})
                        </Typography>
                    )}
                </Button>
            </Box>

            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>Edit Item Field</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent>
                    <ItemsFieldTypePicker
                        items={liveItems}
                        fieldTypes={fieldTypes}
                        onChange={handleTypeChange}
                    />
                    <FieldEdit hid={itemsHid} field={liveItems} lockWidgets={ctx.lockItemsWidgets ?? false} />
                </DialogContent>
            </Dialog>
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
    const [open, setOpen] = useState(false);
    const current = fieldTypes.find((ft) => ft.fieldType === items.fieldType);

    return (
        <Box sx={{ my: 1 }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                <T>Items field type</T>
            </Typography>
            <Button
                variant="outlined"
                size="small"
                startIcon={<CategoryIcon />}
                onClick={() => setOpen(true)}
                sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
            >
                {current?.label ?? items.fieldType}
            </Button>

            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>Select items field type</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent>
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
                </DialogContent>
            </Dialog>
        </Box>
    );
}

export default ItemsChooserButton;
