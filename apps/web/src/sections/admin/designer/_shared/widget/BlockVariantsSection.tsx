import type { IField, IFieldWidget, ISchema, IListResponse } from 'herp-types';
import {
    Box, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
    IconButton, Tooltip, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import WidgetsIcon from '@mui/icons-material/Widgets';
import AltRouteIcon from '@mui/icons-material/AltRoute';
import CallSplitIcon from '@mui/icons-material/CallSplit';
import { useMemo, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import { getHid } from '../../../../../utils/helper';
import { newTempHid } from '../save/references';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedField, useResolvedWidget } from '../field/useResolved';
import { useFieldUpdater } from '../field/useFieldUpdater';
import type { WidgetTypeEntry } from '../save/widgetTypeEntry';
import useConfiguration from '../../../../../utils/useConfiguration';
import { WidgetConfigurator } from './WidgetConfigurator';

/**
 * Per-variant widget chooser for block widgets whose `configuration.variants[]`
 * map a block-variant field hid to a widget that renders that variant instead
 * of the variant field's own `defaultInputWidget` / `defaultDisplayWidget`.
 *
 * Each variant uses the same default/override state machine as the main
 * `WidgetChooser`:
 *   - **Default active** — the variant field's own default widget applies
 *     everywhere. Actions: *override here* (duplicates the default into a
 *     widget stored in `configuration.variants[]`) · *edit default* (behind a
 *     warning — it changes every use of the variant).
 *   - **Overridden** — a placement-only widget applies. Actions: *reset* ·
 *     *edit this widget*.
 *
 * Mode-aware: input mode edits/reads `defaultInputWidget`, display mode
 * `defaultDisplayWidget`. Rendered inline by `WidgetConfigurator` when the
 * active widget type advertises a `variants` configurationSchema entry.
 */

export interface VariantOverride {
    element: string;
    widget: string;
}

interface BlockVariantsSectionProps {
    field: IField;
    outerWidgetHid: string;
    variants: VariantOverride[];
    onChange: (next: VariantOverride[]) => void;
    mode: 'input' | 'display';
}

export function BlockVariantsSection({
    field, outerWidgetHid: _outerWidgetHid, variants, onChange, mode,
}: BlockVariantsSectionProps) {
    const variantList = useMemo(() => {
        const out: Array<{ key: string; subField: IField }> = [];
        // A plain block field exposes its variants on `fields`; a MULTIPLE block
        // field (e.g. InputBlockMultipleDefault) nests the block on `items`, so
        // the variants live on `items.fields`.
        const f = field as IField & { fields?: ISchema; items?: { fields?: ISchema } };
        const fields = f.fields ?? f.items?.fields ?? {};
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

    const setOverride = (variantHid: string, widgetHid: string | undefined) => {
        const next = variants.filter((v) => String(v.element) !== variantHid);
        if (widgetHid) next.push({ element: variantHid, widget: widgetHid });
        onChange(next);
    };

    if (variantList.length === 0) {
        return (
            <Typography variant="body2" sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                <T>This field has no variants.</T>
            </Typography>
        );
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            {variantList.map(({ key, subField }) => {
                const variantHid = String(subField._hid);
                return (
                    <VariantRow
                        key={variantHid}
                        label={subField.label ?? key}
                        subField={subField}
                        mode={mode}
                        overrideHid={overrideMap.get(variantHid)}
                        onSetOverride={(widgetHid) => setOverride(variantHid, widgetHid)}
                    />
                );
            })}
        </Box>
    );
}

interface VariantRowProps {
    label: string;
    subField: IField;
    mode: 'input' | 'display';
    overrideHid: string | undefined;
    onSetOverride: (widgetHid: string | undefined) => void;
}

type EditTarget = { hidOverride: string | null | undefined; isDefault: boolean };

function VariantRow({ label, subField, mode, overrideHid, onSetOverride }: VariantRowProps) {
    const { pushChange } = useDesignerSave();
    const pushFieldUpdate = useFieldUpdater();
    const [editTarget, setEditTarget] = useState<EditTarget | null>(null);
    const [warnOpen, setWarnOpen] = useState(false);

    const channel = mode === 'input' ? 'inputWidget' : 'displayWidget';
    const defaultKey: keyof IField = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';
    const isLayoutCapable = subField.fieldType === 'document' || subField.fieldType === 'block';
    const isOverridden = !!overrideHid;

    // The variant field's CURRENT default widget (after any pending field:update).
    const liveSubField = useResolvedField(String(subField._hid), subField);
    const defaultRef = (liveSubField?.[defaultKey] ?? subField[defaultKey]) as unknown;
    const defaultEmbedded = defaultRef && typeof defaultRef === 'object' && 'widgetType' in defaultRef
        ? (defaultRef as IFieldWidget) : undefined;
    const defaultHid = defaultRef
        ? getHid(defaultRef as Parameters<typeof getHid>[0]) || undefined
        : undefined;
    const defaultWidget = useResolvedWidget(defaultHid ?? '', mode, defaultEmbedded);
    const overrideWidget = useResolvedWidget(overrideHid ?? '', mode, undefined);
    const activeWidget = isOverridden ? overrideWidget : defaultWidget;

    // Active widget TYPE label.
    const typesFilter = JSON.stringify({ widgetType: mode, forFieldsOf: `Field__${subField.fieldType}` });
    const typesQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        `/fieldWidgets/types?filter=${encodeURIComponent(typesFilter)}`,
    );
    const typeLabel = useMemo<string | null>(() => {
        const typeHid = activeWidget?.widgetType ? getHid(activeWidget.widgetType) : '';
        if (!typeHid) return null;
        return (typesQuery.data?.data ?? []).find((wt) => getHid(wt._hid) === typeHid)?.label ?? null;
    }, [activeWidget, typesQuery.data]);

    const handleOverride = () => {
        if (defaultWidget && defaultWidget.widgetType) {
            const tempHid = newTempHid(channel);
            const data = { ...(defaultWidget as IFieldWidget), _hid: tempHid as unknown as IFieldWidget['_hid'] };
            pushChange({ type: channel, op: { kind: 'create', tempHid, data } });
            onSetOverride(tempHid);
            setEditTarget({ hidOverride: tempHid, isDefault: false });
        } else {
            setEditTarget({ hidOverride: null, isDefault: false });
        }
    };

    const handleCommit = (widget: IFieldWidget | null) => {
        if (!editTarget) return;
        const widgetHid = widget && widget._hid ? String(widget._hid) : undefined;
        if (editTarget.isDefault) {
            pushFieldUpdate(subField, { [defaultKey]: widgetHid } as unknown as Partial<IField>);
        } else {
            onSetOverride(widgetHid);
        }
    };

    const buttonLabel = typeLabel ?? (isOverridden ? <T>Custom widget</T> : <T>Default</T>);

    return (
        <Box>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>
                <T>{label}</T>
            </Typography>
            <Box sx={{ display: 'flex', gap: 0.5 }}>
                <Tooltip title={<T>{isOverridden ? 'Overridden for this position' : 'Default widget (applies everywhere)'}</T>}>
                    <Button
                        variant="outlined"
                        size="small"
                        startIcon={isOverridden ? <AltRouteIcon /> : <WidgetsIcon />}
                        onClick={() => {
                            if (isOverridden) setEditTarget({ hidOverride: overrideHid, isDefault: false });
                            else setWarnOpen(true);
                        }}
                        sx={{ textTransform: 'none', justifyContent: 'flex-start', flexGrow: 1, minWidth: 0 }}
                    >
                        {buttonLabel}
                    </Button>
                </Tooltip>
                {isOverridden ? (
                    <Tooltip title={<T>Reset to variant default</T>}>
                        <IconButton size="small" onClick={() => onSetOverride(undefined)}>
                            <RestartAltIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                ) : (
                    <Tooltip title={<T>Override for this position</T>}>
                        <IconButton size="small" onClick={handleOverride}>
                            <CallSplitIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
            </Box>

            <Dialog open={warnOpen} onClose={() => setWarnOpen(false)} maxWidth="xs" fullWidth>
                <DialogTitle><T>Edit the variant's default widget?</T></DialogTitle>
                <DialogContent>
                    <DialogContentText>
                        <T>This is the variant's default — editing it changes every place the variant is used. Override it here instead to change only this position.</T>
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setWarnOpen(false)}><T>Cancel</T></Button>
                    <Button onClick={() => { setWarnOpen(false); handleOverride(); }}><T>Override here</T></Button>
                    <Button color="warning" onClick={() => { setWarnOpen(false); setEditTarget({ hidOverride: undefined, isDefault: true }); }}>
                        <T>Edit default anyway</T>
                    </Button>
                </DialogActions>
            </Dialog>

            <Dialog
                open={editTarget !== null}
                onClose={() => setEditTarget(null)}
                maxWidth={isLayoutCapable ? false : 'lg'}
                fullWidth={!isLayoutCapable}
                PaperProps={isLayoutCapable ? { sx: { width: '80vw', height: '80vh', maxHeight: '80vh' } } : undefined}
            >
                <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <T>{label}</T>
                    <IconButton size="small" onClick={() => setEditTarget(null)}>
                        <CloseIcon />
                    </IconButton>
                </DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                    {editTarget && (
                        <WidgetConfigurator
                            hid={String(subField._hid)}
                            mode={mode}
                            field={subField}
                            onWidgetCommit={handleCommit}
                            {...(editTarget.isDefault ? {} : { existingWidgetHidOverride: editTarget.hidOverride, nameMode: 'variant' as const })}
                        />
                    )}
                </DialogContent>
            </Dialog>
        </Box>
    );
}
