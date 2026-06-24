import type { IField, IFieldWidget, ISchema, IValues } from 'herp-types';
import {
    Box, Button, Dialog, DialogContent, DialogTitle, IconButton, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import WidgetsIcon from '@mui/icons-material/Widgets';
import { useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { getHid } from '../../../../../utils/helper';
import { useChange } from '../save/DesignerSave';
import { useResolvedField } from '../field/useResolved';
import { useFieldUpdater } from '../field/useFieldUpdater';
import { WidgetConfigurator } from './WidgetConfigurator';

/**
 * Per-variant widget chooser for `DisplayBlockContent` and similar widgets
 * whose `configuration.variants[]` map a block-variant field hid to a
 * display widget that should render that variant instead of the variant
 * field's own `defaultDisplayWidget`.
 *
 * Rendered inline in the WidgetConfigurator's "Widget Settings" column when
 * the active widget type advertises a `variants` configurationSchema
 * entry. Each variant gets TWO buttons:
 *
 *  - "Replace widget for this position" — writes the override into the
 *    outer widget's `configuration.variants[]`. Local to this placement
 *    of the block; doesn't touch the variant field itself.
 *  - "Edit default widget" — edits the variant FieldDocument's own
 *    `defaultDisplayWidget`. Global to every place the variant is used.
 *
 * Default "Use default widget" = no entry in `configuration.variants[]`.
 * The reset button next to the override button clears the override.
 */

export interface VariantOverride {
    element: string;
    widget: string;
}

interface BlockVariantsSectionProps {
    /** The host FieldBlock — its `fields` map names each variant
     *  FieldDocument that the renderer might display. */
    field: IField;
    /** Hid of the outer widget (the `DisplayBlockContent` instance). Used
     *  by descendants for keyed lookups + temp-hid stability. */
    outerWidgetHid: string;
    /** Current `configuration.variants[]` from the outer widget. */
    variants: VariantOverride[];
    /** Push the next `configuration.variants[]` upstream. The host
     *  (WidgetConfigurator.handleConfigChange) folds this into the widget op. */
    onChange: (next: VariantOverride[]) => void;
    /** Always 'display' for the block-content widget, but kept explicit so
     *  the inner WidgetConfigurator picks from the right widget pool. */
    mode: 'input' | 'display';
}

type OpenDialog = { variantHid: string; kind: 'override' | 'default' } | null;

export function BlockVariantsSection({
    field, outerWidgetHid: _outerWidgetHid, variants, onChange, mode,
}: BlockVariantsSectionProps) {
    const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
    const pushFieldUpdate = useFieldUpdater();

    // Build the variant list from the block's `fields` map. Each value is
    // a variant FieldDocument; key is its variant name. Strings (legacy
    // unhydrated refs) are skipped — caller should hand us a hydrated
    // field.
    const variantList = useMemo(() => {
        const out: Array<{ key: string; subField: IField }> = [];
        const fields = (field as IField & { fields?: ISchema }).fields ?? {};
        for (const [key, value] of Object.entries(fields)) {
            if (value && typeof value === 'object' && '_hid' in value) {
                out.push({ key, subField: value as IField });
            }
        }
        return out;
    }, [field]);

    const overrideMap = useMemo(() => {
        const map = new Map<string, string>();
        for (const v of variants) {
            if (v && v.element && v.widget) map.set(String(v.element), String(v.widget));
        }
        return map;
    }, [variants]);

    const handleOverrideCommit = (variantHid: string) => (widget: IFieldWidget | null) => {
        // `handleCommit` fires for every selector interaction (widget pick
        // AND every settings edit), so don't close the dialog here — the
        // user would lose the modal mid-edit.
        const next = variants.filter((v) => String(v.element) !== variantHid);
        if (widget && widget._hid) {
            next.push({ element: variantHid, widget: String(widget._hid) });
        }
        onChange(next);
    };

    const handleDefaultCommit = (_variantHid: string, subField: IField) => (widget: IFieldWidget | null) => {
        // "Edit default widget" mode — write back into the variant field's
        // own `defaultDisplayWidget`. `useFieldUpdater` stamps the full
        // snapshot envelope (DesignerSave requires snapshots, not patches).
        const widgetHid = widget && widget._hid ? String(widget._hid) : undefined;
        pushFieldUpdate(subField, {
            defaultDisplayWidget: widgetHid as unknown as IField['defaultDisplayWidget'],
        });
    };

    const handleReset = (variantHid: string) => () => {
        onChange(variants.filter((v) => String(v.element) !== variantHid));
    };

    if (variantList.length === 0) {
        return (
            <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                <T>This field has no variants.</T>
            </Typography>
        );
    }

    return (
        <>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {variantList.map(({ key, subField }) => {
                    const variantHid = String(subField._hid);
                    const overrideHid = overrideMap.get(variantHid);
                    return (
                        <VariantRow
                            key={variantHid}
                            label={subField.label ?? key}
                            subField={subField}
                            mode={mode}
                            overrideHid={overrideHid}
                            onOverrideClick={() => setOpenDialog({ variantHid, kind: 'override' })}
                            onDefaultClick={() => setOpenDialog({ variantHid, kind: 'default' })}
                            onReset={handleReset(variantHid)}
                        />
                    );
                })}
            </Box>

            {/* Per-variant chooser dialog. Same WidgetConfigurator either way;
                the open state's `kind` decides what to do with the
                committed widget. */}
            {openDialog && (() => {
                const entry = variantList.find(({ subField }) => String(subField._hid) === openDialog.variantHid);
                if (!entry) return null;
                const isLayoutCapable = entry.subField.fieldType === 'document'
                    || entry.subField.fieldType === 'block';
                const isOverride = openDialog.kind === 'override';
                const title = isOverride
                    ? `Replace widget for "${entry.subField.label ?? entry.key}"`
                    : `Edit default widget of "${entry.subField.label ?? entry.key}"`;
                const onCommit = isOverride
                    ? handleOverrideCommit(openDialog.variantHid)
                    : handleDefaultCommit(openDialog.variantHid, entry.subField);
                return (
                    <Dialog
                        open
                        onClose={() => setOpenDialog(null)}
                        maxWidth={isLayoutCapable ? false : 'lg'}
                        fullWidth={!isLayoutCapable}
                        PaperProps={isLayoutCapable
                            ? { sx: { width: '80vw', height: '80vh', maxHeight: '80vh' } }
                            : undefined}
                    >
                        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <T>{title}</T>
                            <IconButton size="small" onClick={() => setOpenDialog(null)}>
                                <CloseIcon />
                            </IconButton>
                        </DialogTitle>
                        <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                            <WidgetConfigurator
                                hid={String(entry.subField._hid)}
                                mode={mode}
                                field={entry.subField}
                                onWidgetCommit={onCommit}
                                nameMode={isOverride ? 'variant' : 'default'}
                            />
                        </DialogContent>
                    </Dialog>
                );
            })()}
        </>
    );
}

interface VariantRowProps {
    label: string;
    /** The variant FieldDocument — used to resolve its current
     *  `defaultDisplayWidget` for the "edit default" button label. */
    subField: IField;
    mode: 'input' | 'display';
    overrideHid: string | undefined;
    onOverrideClick: () => void;
    onDefaultClick: () => void;
    onReset: () => void;
}

function VariantRow({
    label, subField, mode, overrideHid, onOverrideClick, onDefaultClick, onReset,
}: VariantRowProps) {
    // Resolved label for the override widget (button #1) — read the
    // pending change-set op so the user sees the freshly-picked label
    // before save.
    const overrideChange = useChange(
        mode === 'input' ? 'inputWidget' : 'displayWidget',
        overrideHid ?? '',
    );
    const overrideLabel = useMemo<string | null>(() => {
        if (!overrideHid) return null;
        if (overrideChange?.kind === 'create' || overrideChange?.kind === 'update') {
            const data = overrideChange.data as { label?: unknown };
            if (typeof data.label === 'string') return data.label;
        }
        return null;
    }, [overrideHid, overrideChange]);

    // For the "Edit default widget" button — resolve the variant field's
    // CURRENT `defaultDisplayWidget` (after any pending field:update in
    // the change-set). The hook respects pushes from a previous "Edit
    // default widget" round-trip in this session.
    const liveSubField = useResolvedField(String(subField._hid), subField);
    const defaultRef = liveSubField?.defaultDisplayWidget ?? subField.defaultDisplayWidget;
    const defaultHid = useMemo<string | undefined>(() => {
        if (!defaultRef) return undefined;
        if (typeof defaultRef === 'string') return defaultRef || undefined;
        if (typeof defaultRef === 'object' && '_hid' in defaultRef && (defaultRef as { _hid?: unknown })._hid) {
            return String((defaultRef as { _hid: unknown })._hid);
        }
        return undefined;
    }, [defaultRef]);
    const defaultChange = useChange(
        mode === 'input' ? 'inputWidget' : 'displayWidget',
        defaultHid ?? '',
    );
    const defaultLabel = useMemo<string | null>(() => {
        if (!defaultHid) return null;
        if (defaultChange?.kind === 'create' || defaultChange?.kind === 'update') {
            const data = defaultChange.data as { label?: unknown };
            if (typeof data.label === 'string') return data.label;
        }
        if (defaultRef && typeof defaultRef === 'object' && 'label' in defaultRef
            && typeof (defaultRef as { label?: unknown }).label === 'string') {
            return (defaultRef as { label: string }).label;
        }
        return null;
    }, [defaultHid, defaultChange, defaultRef]);

    return (
        <Box>
            <Typography
                variant="caption"
                sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}
            >
                <T>{label}</T>
            </Typography>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                {/* Row 1: per-placement override (writes configuration.variants[]) */}
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={<WidgetsIcon />}
                        onClick={onOverrideClick}
                        sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0 }}
                    >
                        {overrideHid
                            ? (overrideLabel ?? getHid(overrideHid as unknown as IValues))
                            : <T>Replace widget for this position</T>}
                    </Button>
                    {overrideHid && (
                        <IconButton
                            size="small"
                            onClick={onReset}
                            title="Reset to variant default"
                        >
                            <RestartAltIcon fontSize="small" />
                        </IconButton>
                    )}
                </Box>
                {/* Row 2: edit the variant field's own defaultDisplayWidget
                    (global to every use of the variant, not local to this
                    placement). */}
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                    <Button
                        variant="text"
                        size="small"
                        startIcon={<WidgetsIcon />}
                        onClick={onDefaultClick}
                        sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0, color: 'text.secondary' }}
                    >
                        <T>Edit default widget</T>
                        {defaultHid && (
                            <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.disabled' }}>
                                · {defaultLabel ?? getHid(defaultHid as unknown as IValues)}
                            </Typography>
                        )}
                    </Button>
                </Box>
            </Box>
        </Box>
    );
}
