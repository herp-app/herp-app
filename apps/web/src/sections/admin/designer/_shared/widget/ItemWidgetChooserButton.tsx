import type { IField, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import type { ComponentType } from 'react';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import WidgetsIcon from '@mui/icons-material/Widgets';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { getHid } from '../../../../../utils/helper';
import { WidgetConfigurator, type WidgetMode } from './WidgetConfigurator';

/**
 * Picker for a FieldMultiple's per-item widget override
 * (`configuration.itemWidget`). Replaces the generic FieldWidget reference input
 * on the multiple widget's config form (wired via `overrides.componentByPath`).
 *
 * Opens a WidgetConfigurator scoped to the ITEMS field — so it only offers widgets
 * valid for the item's field type — and stores the chosen FieldWidget hid in the
 * form value. Empty → each item falls back to its own default widget.
 *
 * Mirrors PlacementWidgetChooserButton, but the "slot" is the surrounding
 * config-form value (`value` / `onChange`) instead of ElementPlacer state.
 */
interface ItemWidgetChooserButtonProps extends IFieldsInputWidgetProps<unknown> {
    mode: WidgetMode;
    /** The multiple's items field — object (preferred) or its hid string. */
    items: IField | string;
}

function ItemWidgetChooserButtonInner({ mode, items, value, onChange }: ItemWidgetChooserButtonProps) {
    const [open, setOpen] = useState(false);

    const currentHid = value ? getHid(value as Parameters<typeof getHid>[0]) : undefined;
    const itemsField = items && typeof items === 'object' ? (items as IField) : undefined;
    const itemsHid = typeof items === 'string'
        ? items
        : (itemsField?._hid ? getHid(itemsField._hid as Parameters<typeof getHid>[0]) : '');

    const handleCommit = (widget: IFieldWidget | null) => {
        // WidgetConfigurator already persisted the widget via its own channel; we
        // only point the config value at the chosen hid (or clear → default).
        onChange(widget && widget._hid ? String(widget._hid) : undefined);
    };

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>Item widget</T>
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<WidgetsIcon />}
                        onClick={() => setOpen(true)}
                        sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0 }}
                    >
                        {currentHid ? currentHid : <T>Use default item widget</T>}
                    </Button>
                    {currentHid && (
                        <IconButton size="small" onClick={() => onChange(undefined)} title="Reset to item default">
                            <RestartAltIcon fontSize="small" />
                        </IconButton>
                    )}
                </Box>
            </Box>

            <Dialog open={open} onClose={() => setOpen(false)} maxWidth="lg" fullWidth>
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>{mode === 'input' ? 'Select Item Input Widget' : 'Select Item Display Widget'}</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {itemsHid && (
                        <WidgetConfigurator
                            hid={itemsHid}
                            mode={mode}
                            field={itemsField}
                            onWidgetCommit={handleCommit}
                            nameMode="variant"
                            // Independent slot: bind to the current item widget, or
                            // `null` so the next pick CREATEs a fresh widget instead
                            // of mutating the item's field default.
                            existingWidgetHidOverride={currentHid ?? null}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}

/** Factory: bake `mode` + `items` into a stable component for
 *  `overrides.componentByPath` (which only passes IFieldsInputWidgetProps). */
export function makeItemWidgetChooserButton(
    mode: WidgetMode,
    items: IField | string,
): ComponentType<IFieldsInputWidgetProps<unknown>> {
    return (props) => <ItemWidgetChooserButtonInner {...props} mode={mode} items={items} />;
}
