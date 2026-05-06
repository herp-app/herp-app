import type { IField, IFieldWidget, IListResponse, ISchema, IValues } from 'herp-types';
import { useMemo, useRef, useState } from 'react';
import {
    Box, Chip, Divider, List, ListItemButton, ListItemText, Typography,
} from '@mui/material';
import WidgetsIcon from '@mui/icons-material/Widgets';
import CheckIcon from '@mui/icons-material/Check';
import useConfiguration from '../../../../utils/useConfiguration';
import { getHid } from '../../../../utils/helper';
import T from '../../../../components/translation/Translation';
import Form from '../../../../components/forms/Form';
import type { FormActionRef } from '../../../../components/forms/FormAction';
import { type WidgetTypeEntry } from '../forms/WidgetPreview';
import { PreviewSlot } from './FieldPreview';
import { useChange, useDesignerSave } from './DesignerSave';

/**
 * InputWidgetSelector / DisplayWidgetSelector.
 *
 * Three-column inline chooser (no button, no dialog) — the consumer is
 * responsible for the surrounding UI:
 *
 *   - Col 1: list of available widget types + a "Default" entry.
 *   - Col 2: live `<FieldPreview>` (and a test-value input in display mode).
 *   - Col 3: settings form rendered against `configurationSchema`,
 *            streaming edits live into the preview.
 *
 * Commits live: every selection or config change pushes ChangeOps into the
 * surrounding `<DesignerSave>` immediately. No Confirm/Cancel — interaction
 * *is* the commit. A stable temp-hid is allocated on first edit and reused
 * across widget-type switches so the change set stays clean.
 */

export type WidgetMode = 'input' | 'display';

export interface WidgetSelectorProps {
    /** Hid of the field whose widget is being chosen. */
    hid: string;
    mode: WidgetMode;
    /** Optional preloaded field — skips internal fetch. */
    field?: IField;
    /** Optional preloaded widget types — skips internal fetch. */
    widgetTypes?: WidgetTypeEntry[];
    /** Optional initial value for the preview (real data for display widgets). */
    previewValue?: unknown;
    /**
     * When provided, the selector pushes only widget create/update/delete to
     * DesignerSave; the host (e.g. FieldEdit) is responsible for the
     * `field:update` that points the field at the chosen widget. The callback
     * fires with the new widget reference (full IFieldWidget on pick, `null`
     * on Default). For standalone usage (no host), omit this prop and the
     * selector pushes both widget and field updates itself.
     */
    onWidgetCommit?: (widget: IFieldWidget | null) => void;
}

export function WidgetSelector({
    hid,
    mode,
    field: fieldProp,
    widgetTypes: widgetTypesProp,
    previewValue,
    onWidgetCommit,
}: WidgetSelectorProps) {
    // ── Data loading ─────────────────────────────────────────────────
    const fieldQuery = useConfiguration<IField>(fieldProp ? undefined : `/fields/${hid}`);
    const field = fieldProp ?? fieldQuery.data;

    const fieldType = field?.fieldType;
    const itemsFieldType = useMemo<string | null>(() => {
        if (fieldType !== 'multiple') return null;
        const items = (field as { items?: { fieldType?: string } } | undefined)?.items;
        return items?.fieldType ?? null;
    }, [fieldType, field]);

    // Standard fetch — widgets registered for the host field's type.
    const directFilterStr = useMemo(() => {
        if (!fieldType) return null;
        return JSON.stringify({ widgetType: mode, forFieldsOf: `Field__${fieldType}` });
    }, [fieldType, mode]);
    const directQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        !widgetTypesProp && directFilterStr
            ? `/fieldWidgets/types?filter=${encodeURIComponent(directFilterStr)}`
            : undefined,
    );

    // For `FieldMultiple` hosts only: also fetch widgets registered for the
    // INNER item field type with `multiple: true`. These render multi-value
    // collections (e.g. Tags for an enumeration array). They MUST NOT be
    // offered when the host is not multiple — would crash on non-array values.
    const itemsFilterStr = useMemo(() => {
        if (!itemsFieldType) return null;
        return JSON.stringify({ widgetType: mode, forFieldsOf: `Field__${itemsFieldType}`, multiple: true });
    }, [itemsFieldType, mode]);
    const itemsQuery = useConfiguration<IListResponse<WidgetTypeEntry>>(
        !widgetTypesProp && itemsFilterStr
            ? `/fieldWidgets/types?filter=${encodeURIComponent(itemsFilterStr)}`
            : undefined,
    );

    const widgetTypes = useMemo<WidgetTypeEntry[]>(() => {
        if (widgetTypesProp) return widgetTypesProp;
        const direct = directQuery.data?.data ?? [];
        if (fieldType === 'multiple') {
            const items = itemsQuery.data?.data ?? [];
            return [...direct, ...items];
        }
        // Defensive: if some `multiple: true` widget slips through the filter
        // backend-side, drop it client-side too — host isn't multiple here.
        return direct.filter((wt) => wt.multiple !== true);
    }, [widgetTypesProp, directQuery.data, itemsQuery.data, fieldType]);


    // ── State source of truth ────────────────────────────────────────
    //
    // The component keeps its own selection state (typeHid + config) and
    // pushes mirrored writes into DesignerSave for save. Reading back from
    // DesignerSave to drive the UI was indirect (field-ref → widget-op
    // lookup) and brittle when the field reference is just a hid string.
    // Local state is the source of truth for highlight + preview + settings;
    // DesignerSave just receives the changes.
    const { pushChange } = useDesignerSave();
    const widgetField: keyof IField = mode === 'input' ? 'defaultInputWidget' : 'defaultDisplayWidget';

    // Real (saved) widget hid from the loaded field. Uniformly extracted via
    // `getHid` — works whether the field's widget reference is an embedded
    // IFieldWidget, a bare hid string, or a HerpId-wrapper object.
    const existingWidgetHid = useMemo<string | undefined>(() => {
        const loaded = field?.[widgetField];
        if (!loaded) return undefined;
        const h = getHid(loaded as Parameters<typeof getHid>[0]);
        return h || undefined;
    }, [field, widgetField]);

    // Always re-fetch the widget by hid for a single, predictable code path.
    // The field's embedded shape varies across responses; the dedicated
    // `/fieldWidgets/<hid>` endpoint reliably returns the full widget with
    // widgetType + configuration. Skip fetches for `__tmp_*` hids — those
    // widgets exist only in the surrounding DesignerSave's pending changes
    // (e.g. after the user picks a widget here, the host pushes a tempHid
    // back into the field), and a fetch would 500.
    const widgetByHidNeeded = !!existingWidgetHid && !existingWidgetHid.startsWith('__tmp_');
    const widgetByHidQuery = useConfiguration<IFieldWidget>(
        widgetByHidNeeded ? `/fieldWidgets/${existingWidgetHid}` : undefined,
    );
    // For temp hids (or for any in-flight pending change), fall back to the
    // surrounding DesignerSave's pending op so reopening the dialog shows the
    // previously picked widget instead of resetting to "Default".
    const widgetChangeFromSave = useChange(
        mode === 'input' ? 'inputWidget' : 'displayWidget',
        existingWidgetHid ?? '',
    );
    const widgetFromSave = useMemo<IFieldWidget | undefined>(() => {
        if (widgetChangeFromSave?.kind === 'create') {
            return { ...(widgetChangeFromSave.data as object), _hid: widgetChangeFromSave.tempHid } as IFieldWidget;
        }
        if (widgetChangeFromSave?.kind === 'update') {
            return { ...(widgetChangeFromSave.data as object), _hid: widgetChangeFromSave.hid } as IFieldWidget;
        }
        return undefined;
    }, [widgetChangeFromSave]);
    const loadedWidget = widgetByHidQuery.data ?? widgetFromSave;

    // Gate the preview until all queries finish — avoids unnecessary widget
    // mount/unmount cascades while the chosen widget type is still resolving.
    // When the widget fetch is skipped (temp hid or no widget set), it counts
    // as ready immediately.
    const previewReady = !!widgetTypesProp
        || ((!directFilterStr || directQuery.isSuccess || directQuery.isError)
            && (!itemsFilterStr || itemsQuery.isSuccess || itemsQuery.isError)
            && (!widgetByHidNeeded || widgetByHidQuery.isSuccess || widgetByHidQuery.isError));

    const initialTypeHid = useMemo(() => {
        return loadedWidget?.widgetType ? getHid(loadedWidget.widgetType) : null;
    }, [loadedWidget]);
    const initialConfig = useMemo<IValues>(() => {
        return (loadedWidget?.configuration ?? {}) as IValues;
    }, [loadedWidget]);

    // Local selection. `undefined` = follow the loaded field; `null` = explicit
    // Default; `{typeHid, config}` = a user-picked widget type with its config.
    type Picked = { typeHid: string; config: IValues } | null | undefined;
    const [picked, setPicked] = useState<Picked>(undefined);

    // In-preview value, lifted ABOVE the PreviewSlot's key boundary so user
    // input survives widget switches. Each remount of FieldPreview re-seeds
    // the inner Form from this value.
    const [editedValue, setEditedValue] = useState<unknown>(previewValue);

    // Per-widget-type config memory. When the user edits a widget's settings
    // and switches away to another widget (or Default), the previous
    // configuration is kept here so it can be restored on switch-back. Only
    // the *currently selected* widget is committed to DesignerSave; cached
    // configs for other types stay local.
    const [configCache, setConfigCache] = useState<Record<string, IValues>>({});

    const currentTypeHid: string | null = picked === undefined
        ? initialTypeHid
        : picked === null ? null : picked.typeHid;
    const currentConfig: IValues = picked === undefined
        ? initialConfig
        : picked === null ? ({} as IValues) : picked.config;

    // Stable temp-hid — allocated once on first push, reused across type switches
    // so DesignerSave's change set stays at one widget op per selector instance.
    const tempHidRef = useRef<string | null>(null);
    const ensureTempHid = () => {
        if (!tempHidRef.current) tempHidRef.current = `__tmp_${mode}Widget_${randomToken()}`;
        return tempHidRef.current;
    };

    const pushWidget = (widgetData: ReturnType<typeof buildWidgetValue>) => {
        const widgetType = mode === 'input' ? 'inputWidget' : 'displayWidget';
        if (existingWidgetHid) {
            pushChange({ type: widgetType, op: { kind: 'update', hid: existingWidgetHid, data: widgetData } });
            return existingWidgetHid;
        }
        const tempHid = ensureTempHid();
        pushChange({ type: widgetType, op: { kind: 'create', tempHid, data: widgetData } });
        return tempHid;
    };

    // Notify host of the new field-level widget reference. When `onWidgetCommit`
    // is provided, the host owns the `field:update` push (e.g. FieldEdit pushes
    // a full IField snapshot via Form onChange). Otherwise we push the partial
    // field update ourselves for standalone usage.
    const commitFieldRef = (widget: IFieldWidget | null, widgetHidForField: string | undefined) => {
        if (onWidgetCommit) {
            onWidgetCommit(widget);
            return;
        }
        pushChange({
            type: 'field',
            op: { kind: 'update', hid, data: { [widgetField]: widgetHidForField } },
        });
    };

    const handleSelectType = (wt: WidgetTypeEntry) => {
        if (!field) return;
        const wtHid = getHid(wt._hid);
        if (currentTypeHid === wtHid) return; // no-op switch

        // Restore from cache if available, then fall back to the loaded
        // widget's config (if this is the originally-saved widget type), then
        // to the example config from the widget type definition.
        const config: IValues = configCache[wtHid]
            ?? (initialTypeHid === wtHid ? initialConfig : ((wt.exampleConfiguration ?? {}) as IValues));
        // Local state first so UI reflects the click immediately, regardless
        // of how DesignerSave reactivity propagates.
        setPicked({ typeHid: wtHid, config });
        setConfigCache((prev) => prev[wtHid] ? prev : { ...prev, [wtHid]: config });

        const widgetData = buildWidgetValue({
            existingHid: existingWidgetHid,
            fieldName: field.name,
            fieldBundle: field.bundle,
            widgetTypeName: wt.name,
            widgetTypeLabel: wt.label,
            widgetTypeHid: wtHid,
            configuration: config,
        });
        const widgetHid = pushWidget(widgetData);
        commitFieldRef({ ...widgetData, _hid: widgetHid } as IFieldWidget, widgetHid);
    };

    const handleSelectDefault = () => {
        if (!currentTypeHid) return; // already default
        setPicked(null);
        // Drop the field's widget reference. If we had a pending create with our
        // temp hid, also push a delete to cancel that create from the change set.
        commitFieldRef(null, undefined);
        if (!existingWidgetHid && tempHidRef.current) {
            pushChange({
                type: mode === 'input' ? 'inputWidget' : 'displayWidget',
                op: { kind: 'delete', hid: tempHidRef.current },
            });
            tempHidRef.current = null;
        }
    };

    const handleConfigChange = (changedValues: IValues) => {
        if (!field || !currentTypeHid) return;
        const wt = widgetTypes.find((t) => getHid(t._hid) === currentTypeHid);
        if (!wt) return;
        setPicked({ typeHid: currentTypeHid, config: changedValues });
        setConfigCache((prev) => ({ ...prev, [currentTypeHid]: changedValues }));
        const widgetData = buildWidgetValue({
            existingHid: existingWidgetHid,
            fieldName: field.name,
            fieldBundle: field.bundle,
            widgetTypeName: wt.name,
            widgetTypeLabel: wt.label,
            widgetTypeHid: currentTypeHid,
            configuration: changedValues,
        });
        const widgetHid = pushWidget(widgetData);
        // Also notify the host (FieldEdit form) so its `defaultInputWidget`
        // atom keeps the latest embedded widget object — without this, a
        // subsequent `field:update` push would carry the stale widget config
        // and external preview consumers (e.g. FormDesigner canvas) wouldn't
        // see config edits propagate.
        commitFieldRef({ ...widgetData, _hid: widgetHid } as IFieldWidget, widgetHid);
    };

    // ── Active widget type (for preview + settings on the right) ─────
    const activeType = useMemo(() => {
        if (!currentTypeHid) return null;
        return widgetTypes.find((t) => getHid(t._hid) === currentTypeHid) ?? null;
    }, [currentTypeHid, widgetTypes]);

    // When Default is active we still render a preview using the first
    // available widget type as a representative system default. Settings are
    // hidden for the default — the user has no override to configure.
    const defaultPreviewType = !activeType && widgetTypes.length > 0 ? widgetTypes[0] : null;
    const previewType = activeType ?? defaultPreviewType;
    const previewConfig: IValues = activeType
        ? currentConfig
        : ((defaultPreviewType?.exampleConfiguration ?? {}) as IValues);
    const isDefault = !activeType && !!defaultPreviewType;

    const configActionRef = useRef<FormActionRef>(null);
    const hasConfigSchema = !!activeType?.configurationSchema
        && Object.keys(activeType.configurationSchema).length > 0;

    // Stable widget reference — recomputed only when type or config actually
    // changes. Keeps `previewField` memoization in `FieldPreview` stable so
    // the live-settings re-seed effect doesn't fire on every render.
    const previewWidget = useMemo<IFieldWidget | null>(() => {
        if (!previewType) return null;
        return {
            _hid: 'preview-widget',
            type: 'fieldWidget',
            bundle: '',
            name: previewType.name,
            label: previewType.label,
            widgetType: previewType._hid,
            configuration: previewConfig,
        } as IFieldWidget;
    }, [previewType, previewConfig]);

    return (
        <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 1fr) 2fr 2fr', gap: 2, minHeight: 400 }}>
            {/* Col 1: widget type list */}
            <Box sx={{ borderRight: 1, borderColor: 'divider', pr: 2 }}>
                <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary' }}>
                    <T>Available Widgets</T>
                </Typography>

                <List dense disablePadding>
                    <ListItemButton
                        selected={!currentTypeHid}
                        onClick={handleSelectDefault}
                        sx={{ borderRadius: 1, mb: 0.5 }}
                    >
                        <ListItemText
                            primary={<T>Default</T>}
                            secondary={<T>Use the system default widget for this field type</T>}
                        />
                        {!currentTypeHid && (
                            <Chip label={<T>Active</T>} size="small" color="primary" variant="outlined" />
                        )}
                    </ListItemButton>

                    <Divider sx={{ my: 1 }} />

                    {widgetTypes.map((wt) => {
                        const wtHid = getHid(wt._hid);
                        const isActive = currentTypeHid === wtHid;
                        return (
                            <ListItemButton
                                key={wtHid}
                                selected={isActive}
                                onClick={() => handleSelectType(wt)}
                                sx={{ borderRadius: 1, mb: 0.5 }}
                            >
                                <ListItemText primary={wt.label} secondary={wt.description} />
                                {isActive && <CheckIcon color="primary" fontSize="small" />}
                            </ListItemButton>
                        );
                    })}

                    {widgetTypes.length === 0 && (
                        <Typography variant="body2" sx={{ color: 'text.secondary', p: 2 }}>
                            <T>No widgets available for this field type.</T>
                        </Typography>
                    )}
                </List>
            </Box>

            {/* Col 2: preview */}
            <Box sx={{ borderRight: 1, borderColor: 'divider', pr: 2 }}>
                {previewReady && previewType ? (
                    <>
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                            {isDefault
                                ? <><T>Default</T> · {previewType.label}</>
                                : previewType.label}
                        </Typography>
                        {previewType.description && (
                            <Typography variant="body2" sx={{ color: 'text.secondary', mb: 2 }}>
                                {previewType.description}
                            </Typography>
                        )}

                        <Divider sx={{ my: 2 }} />

                        <Typography
                            variant="caption"
                            sx={{ color: 'text.secondary', textTransform: 'uppercase', fontWeight: 600, display: 'block', mb: 1 }}
                        >
                            <T>Preview</T>
                        </Typography>
                        <Box sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default' }}>
                            {field && previewWidget && (
                                <PreviewSlot
                                    slotKey={`${getHid(previewType._hid)}::${isDefault ? 'default' : 'active'}`}
                                    field={field}
                                    widget={previewWidget}
                                    mode={mode}
                                    initialValue={editedValue}
                                    onValueChange={setEditedValue}
                                />
                            )}
                        </Box>

                        {/* Display mode only: a stable input below the preview so
                            the user can enter test data. Slot key is fixed so this
                            input doesn't remount when the display widget switches —
                            the in-progress value survives every switch. */}
                        {mode === 'display' && field && (
                            <>
                                <Divider sx={{ my: 2 }} />
                                <Typography
                                    variant="caption"
                                    sx={{ color: 'text.secondary', textTransform: 'uppercase', fontWeight: 600, display: 'block', mb: 1 }}
                                >
                                    <T>Test Value</T>
                                </Typography>
                                <Box sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.paper' }}>
                                    <PreviewSlot
                                        slotKey={`${getHid(field._hid)}::display-test-input`}
                                        field={field}
                                        widget={null}
                                        mode="input"
                                        initialValue={editedValue}
                                        onValueChange={setEditedValue}
                                    />
                                </Box>
                            </>
                        )}
                    </>
                ) : (
                    <EmptyColumn />
                )}
            </Box>

            {/* Col 3: settings form (only meaningful for explicit widget pick) */}
            <Box sx={{ pl: 1 }}>
                {activeType && hasConfigSchema ? (
                    <>
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                            <T>Widget Settings</T>
                        </Typography>
                        <Divider sx={{ my: 2 }} />
                        <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', p: 2 }}>
                            <Form
                                key={getHid(activeType._hid)}
                                hid="widgetConfig"
                                name="widgetConfig"
                                schema={activeType.configurationSchema as ISchema}
                                values={currentConfig}
                                actionRef={configActionRef}
                                onChange={handleConfigChange}
                            />
                        </Box>
                    </>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'text.secondary', textAlign: 'center', px: 2 }}>
                        <WidgetsIcon sx={{ fontSize: 32, opacity: 0.3, mb: 1 }} />
                        <Typography variant="body2">
                            {!previewType
                                ? <T>No widgets available for this field type.</T>
                                : isDefault
                                    ? <T>System default — nothing to configure. Pick a widget to override.</T>
                                    : <T>This widget has no configuration.</T>}
                        </Typography>
                    </Box>
                )}
            </Box>
        </Box>
    );
}

function EmptyColumn() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'text.secondary' }}>
            <WidgetsIcon sx={{ fontSize: 48, opacity: 0.3, mb: 1 }} />
            <Typography variant="body2">
                <T>No widgets available for this field type.</T>
            </Typography>
        </Box>
    );
}

export function InputWidgetSelector(props: Omit<WidgetSelectorProps, 'mode'>) {
    return <WidgetSelector {...props} mode="input" />;
}

export function DisplayWidgetSelector(props: Omit<WidgetSelectorProps, 'mode'>) {
    return <WidgetSelector {...props} mode="display" />;
}

// ── Helpers ──────────────────────────────────────────────────────────

/** Wire format for the widget object sent to the backend. */
function buildWidgetValue(opts: {
    existingHid?: string;
    fieldName: string;
    fieldBundle: string;
    widgetTypeName: string;
    widgetTypeLabel: string;
    widgetTypeHid: string;
    configuration: IValues;
}) {
    const name = `${opts.fieldName}${opts.widgetTypeName.charAt(0).toUpperCase()}${opts.widgetTypeName.slice(1)}`;
    return {
        _hid: opts.existingHid ?? '',
        type: 'fieldWidget' as const,
        bundle: opts.fieldBundle,
        name,
        label: opts.widgetTypeLabel,
        widgetType: opts.widgetTypeHid,
        configuration: opts.configuration,
    };
}

function randomToken(): string {
    return Math.floor(Math.random() * 1e9).toString(36);
}

export type { WidgetTypeEntry };
