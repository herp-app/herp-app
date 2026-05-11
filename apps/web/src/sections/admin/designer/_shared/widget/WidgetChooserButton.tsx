import type { IField, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import LockIcon from '@mui/icons-material/Lock';
import WidgetsIcon from '@mui/icons-material/Widgets';
import React, { createContext, useContext, useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { useChange } from '../save/DesignerSave';
import { WidgetSelector } from './WidgetSelector';

/**
 * Form-widget that renders as a button showing the currently chosen widget.
 * Click opens a Dialog with the inline `<WidgetSelector>`. Selection is
 * committed live to the form's atom via `onChange` (form-side state) and to
 * DesignerSave's widget store via the selector's own pushes; the surrounding
 * `<FieldEdit>` owns the field-level snapshot push (see DESIGNER_STRUCTURE.md
 * "Store full snapshots, not patches").
 *
 * Plug into a Form via `overrides.componentByPath` for `defaultInputWidget`
 * and `defaultDisplayWidget` paths. The host must wrap the form in
 * `<FieldEditContext.Provider>` so the button knows the outer field hid.
 */

interface FieldEditCtx {
    outerFieldHid: string;
    field: IField;
    previewValue?: unknown;
    /** When true, the chooser button renders disabled with a lock indicator.
     *  Set by a parent multiple-field whose chosen widget is a combined-multi
     *  (the combined widget owns rendering for the items widget too). */
    lockWidgets?: boolean;
    /** When the field is a multiple host: pass-through lock for the nested
     *  items editor. Forwarded as `lockWidgets` to the items `<FieldEdit>`. */
    lockItemsWidgets?: boolean;
    /** Parent's input widget resolved to a full embedded `IFieldWidget`. The
     *  loaded field may carry just a hid string; FieldEdit fetches the widget
     *  for locking and stashes the result here so other overrides (e.g. the
     *  default-value renderer) don't have to refetch. */
    resolvedInputWidget?: IFieldWidget;
}

export const FieldEditContext = createContext<FieldEditCtx | null>(null);

type Mode = 'input' | 'display';

type WidgetValue = IFieldWidget | string | null | undefined;

interface Props extends IFieldsInputWidgetProps<WidgetValue> {
    mode: Mode;
}

function WidgetChooserButton(props: Props) {
    const { value, onChange, onBlur, field: settingsField, mode } = props;
    const ctx = useContext(FieldEditContext);
    const [open, setOpen] = useState(false);
    // Layout-capable field types pull in the layout editor (Col 2) which
    // needs more room. Other field types keep the default `lg` dialog so the
    // widget chooser stays compact for simple cases.
    const isLayoutCapableField = ctx?.field?.fieldType === 'document'
        || ctx?.field?.fieldType === 'block';

    // The form atom for `defaultInputWidget` is typed as `string` in the
    // schema (it stores the chosen widget's hid). Resolve to the full widget
    // data via the parallel DesignerSave change op so the button can show a
    // meaningful label instead of just the hid string.
    const widgetHid = typeof value === 'string'
        ? value
        : (value && typeof value === 'object' && '_hid' in value ? String(value._hid) : '');
    const widgetChange = useChange(mode === 'input' ? 'inputWidget' : 'displayWidget', widgetHid);
    const resolvedLabel = useMemo<string | null>(() => {
        if (widgetChange?.kind === 'create' || widgetChange?.kind === 'update') {
            const data = widgetChange.data as { label?: unknown };
            if (typeof data.label === 'string') return data.label;
        }
        if (value && typeof value === 'object' && 'label' in value && typeof value.label === 'string') {
            return value.label;
        }
        return null;
    }, [widgetChange, value]);

    const handleCommit = (widget: IFieldWidget | null) => {
        onChange(widget);
        onBlur(widget);
    };

    if (!ctx) {
        return (
            <Typography variant="caption" color="error">
                FieldEditContext missing — render `&lt;WidgetChooserButton&gt;` inside `&lt;FieldEdit&gt;`.
            </Typography>
        );
    }

    if (ctx.lockWidgets) {
        return (
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{settingsField.label}</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<LockIcon />}
                    disabled
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    <T>Managed by parent multiple field</T>
                </Button>
            </Box>
        );
    }

    return (
        <>
            <Box sx={{ my: 1 }}>
                <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                    <T>{settingsField.label}</T>
                </Typography>
                <Button
                    variant="outlined"
                    size="small"
                    startIcon={<WidgetsIcon />}
                    onClick={() => setOpen(true)}
                    sx={{ textTransform: 'none', justifyContent: 'flex-start', width: '100%' }}
                >
                    {resolvedLabel ?? <T>Default</T>}
                </Button>
            </Box>

            <Dialog
                open={open}
                onClose={() => setOpen(false)}
                // Document/block widgets pull in a full layout editor in Col 2,
                // which needs significantly more room than a regular preview.
                // Other field types stay at the standard `lg` width.
                maxWidth={isLayoutCapableField ? false : 'lg'}
                fullWidth={!isLayoutCapableField}
                PaperProps={isLayoutCapableField
                    ? { sx: { width: '80vw', height: '80vh', maxHeight: '80vh' } }
                    : undefined}
            >
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>{mode === 'input' ? 'Select Input Widget' : 'Select Display Widget'}</T>
                    <IconButton size="small" onClick={() => setOpen(false)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    <WidgetSelector
                        hid={ctx.outerFieldHid}
                        mode={mode}
                        field={ctx.field}
                        previewValue={ctx.previewValue}
                        onWidgetCommit={handleCommit}
                    />
                </DialogContent>
            </Dialog>
        </>
    );
}

/** Stable component for `componentByPath` overrides — input-widget chooser. */
export const InputWidgetChooserButton: React.ComponentType<IFieldsInputWidgetProps<WidgetValue>> = (props) => (
    <WidgetChooserButton {...props} mode="input" />
);

/** Stable component for `componentByPath` overrides — display-widget chooser. */
export const DisplayWidgetChooserButton: React.ComponentType<IFieldsInputWidgetProps<WidgetValue>> = (props) => (
    <WidgetChooserButton {...props} mode="display" />
);

export default WidgetChooserButton;
