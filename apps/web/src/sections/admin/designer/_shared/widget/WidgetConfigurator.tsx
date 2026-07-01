import type { IEntity, IField, IFieldMultiple, IFieldReference, IFieldWidget, ILayout, ILayoutRegion, ILayoutSlotMapping, IListResponse, ISchema, IValues } from 'herp-types';
import type { IFormOverrides } from '../../../../../components/forms/FormInterfaces';
import { makeItemWidgetChooserButton } from './ItemWidgetChooserButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
    Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
    Divider, IconButton, List, ListItemButton, ListItemText, Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import WidgetsIcon from '@mui/icons-material/Widgets';
import CheckIcon from '@mui/icons-material/Check';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import T from '../../../../../components/translation/Translation';
import Form from '../../../../../components/forms/Form';
import type { FormActionRef } from '../../../../../components/forms/FormAction';
import { type WidgetTypeEntry } from '../save/widgetTypeEntry';
import { PreviewSlot } from '../field/FieldPreview';
import { useDesignerSave } from '../save/DesignerSave';
import { useResolvedWidget } from '../field/useResolved';
import { newTempHid, type TempHid } from '../save/references';
import { normalizeLayoutRoot } from '../layout/normalizeLayoutRoot';
import DocumentLayoutPreview, {
    DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID,
    DOCUMENT_LAYOUT_FALLBACK_ROOT,
    defaultSlotsForFields,
} from '../layout/DocumentLayoutPreview';
import { BlockVariantsSection, type VariantOverride } from './BlockVariantsSection';
import { DataContextProvider } from '../../../../../app/dataContext/DataContext';
import { ConfigContext } from '../../../../../app/dataContext/ConfigContext';
import { usePublishContext } from '../../../../../app/dataContext/usePublishContext';
import { contentId, contentValues, currentUser, documentValues, hostContext, referencedContent, type ContextContract } from 'herp-context';

/**
 * InputWidgetConfigurator / DisplayWidgetConfigurator.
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

/**
 * How the auto-generated widget name is shaped.
 *
 *  - 'default' (typical): `<fieldName><WidgetTypeName>` — used when the
 *    widget IS the field's default (FieldEdit's defaultInputWidget /
 *    defaultDisplayWidget pickers). Widget-type names commonly end in
 *    "Default" (e.g. `multipleInputDefault`), so this produces names like
 *    `contentBlocksMultipleInputDefault` — accurate when the widget is
 *    actually the default.
 *
 *  - 'variant': `<fieldName><WidgetTypeName-minus-Default>Variant` — used
 *    when the widget is a per-placement override (PlacementWidgetChooserButton).
 *    Strips the misleading "Default" tail of the type name and tags the
 *    widget as a variant, e.g. `contentBlocksMultipleInputVariant`. Names
 *    aren't auto-disambiguated across multiple variants of the same field;
 *    rename in yml if collisions matter.
 */
export type WidgetNameMode = 'default' | 'variant';

export interface WidgetConfiguratorProps {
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
    /** Shape of the auto-generated widget name — see `WidgetNameMode`.
     *  Defaults to `'default'`. PlacementWidgetChooserButton passes
     *  `'variant'` so the new widget isn't misnamed `…Default`. */
    nameMode?: WidgetNameMode;
    /** Override the "existing widget" the selector binds to. Without this
     *  the selector infers it from `field.defaultInputWidget` /
     *  `defaultDisplayWidget` — correct for the field-default chooser, but
     *  wrong for callers that manage their own widget slot (e.g.
     *  PlacementWidgetChooserButton drives `placement.widget`, which is
     *  independent of the field's defaults). When set to a hid string the
     *  selector treats that as the existing widget to UPDATE. When set to
     *  `null` the selector ignores the field-derived hid and always
     *  CREATEs a fresh widget — necessary so a placement override never
     *  silently mutates the field's default. */
    existingWidgetHidOverride?: string | null;
}

export function WidgetConfigurator({
    hid,
    mode,
    field: fieldProp,
    widgetTypes: widgetTypesProp,
    previewValue,
    onWidgetCommit,
    nameMode = 'default',
    existingWidgetHidOverride,
}: WidgetConfiguratorProps) {
    // ── Data loading ─────────────────────────────────────────────────
    const fieldQuery = useConfiguration<IField>(fieldProp ? undefined : `/fields/${hid}`);
    const field = fieldProp ?? fieldQuery.data;

    const fieldType = field?.fieldType;
    const itemsFieldType = useMemo<string | null>(() => {
        if (fieldType !== 'multiple') return null;
        const items = (field as { items?: { fieldType?: string } } | undefined)?.items;
        return items?.fieldType ?? null;
    }, [fieldType, field]);

    // Reference content-type of the host field — used to gate user-specific
    // reference widgets (referenceUser*) so they only appear when the field
    // actually references the user collection. Resolution covers both the
    // direct case (`field.reference.type`) and the multi case
    // (`field.items.reference.type`).
    const referenceContentType = useMemo<string | undefined>(() => {
        if (!field) return undefined;
        if (fieldType === 'reference' || fieldType === 'referenceBackwards') {
            return (field as { reference?: { type?: string } }).reference?.type;
        }
        if (fieldType === 'multiple') {
            const items = (field as { items?: { reference?: { type?: string } } }).items;
            return items?.reference?.type;
        }
        return undefined;
    }, [field, fieldType]);

    // Contracts the pill picker inside the widget config may offer — the
    // schema-only mirror of what the *designed runtime* publishes. The host
    // field's own sub-values are `documentValues` for document/block hosts and
    // `referencedContent` for reference hosts (matches OuterFieldDataContext +
    // the runtime widget). `formValues` (the config form's own state) is
    // deliberately absent. Replaces the old `excludeContextKeys` regex scope.
    const configContracts = useMemo<ContextContract[]>(() => {
        const ambient = [currentUser, contentValues, contentId, hostContext];
        if (!field) return ambient;
        const effective = (fieldType === 'multiple' && field.items && typeof field.items === 'object')
            ? (field.items as IField)
            : field;
        const fieldContract = (effective.fieldType === 'document' || effective.fieldType === 'block')
            ? documentValues
            : referencedContent;
        return [fieldContract, ...ambient];
    }, [field, fieldType]);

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
        const all = fieldType === 'multiple'
            ? [...direct, ...(itemsQuery.data?.data ?? [])]
            // Defensive: if some `multiple: true` widget slips through the
            // backend filter, drop it client-side too — host isn't multiple.
            : direct.filter((wt) => wt.multiple !== true);
        // Gate user-specific reference widgets (referenceUser*Display /
        // referenceUser*Input) so they only appear when the field actually
        // references the user collection. Outside that scope the widgets
        // crash at render time ("This widget is only for User references"),
        // so hiding them avoids the dead choice in the chooser.
        // System-only widgets are excluded server-side (FieldWidgetResolver
        // .getFieldWidgetTypes), so the list here is already free of them.
        return all.filter((wt) => {
            if (!isUserReferenceWidgetName(wt.name)) return true;
            return referenceContentType === 'Content__system__users';
        });
    }, [widgetTypesProp, directQuery.data, itemsQuery.data, fieldType, referenceContentType]);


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

    // Real (saved) widget hid this selector binds to. When the caller
    // passes `existingWidgetHidOverride` it wins outright — that path is
    // for slots that manage their own widget independently of the field's
    // defaults (e.g. PlacementWidgetChooserButton, which routes through
    // `placement.widget` and must NOT mutate the field's default widget
    // when the user picks a placement-level override). A `null` override
    // explicitly disables the field-derived fallback so every pick goes
    // through the CREATE path. Without override, we infer from the field's
    // `defaultInputWidget` / `defaultDisplayWidget` — correct for the
    // default-widget chooser. `getHid` handles both string and embedded
    // shapes uniformly.
    const existingWidgetHid = useMemo<string | undefined>(() => {
        if (existingWidgetHidOverride !== undefined) {
            return existingWidgetHidOverride === null ? undefined : existingWidgetHidOverride;
        }
        const loaded = field?.[widgetField];
        if (!loaded) return undefined;
        const h = getHid(loaded as Parameters<typeof getHid>[0]);
        return h || undefined;
    }, [field, widgetField, existingWidgetHidOverride]);

    // Always re-fetch the widget by hid for a single, predictable code path.
    // The field's embedded shape varies across responses; the dedicated
    // `/fieldWidgets/<hid>` endpoint reliably returns the full widget with
    // widgetType + configuration. Skip fetches for `__tmp_*` hids — those
    // widgets exist only in the surrounding DesignerSave's pending changes.
    const widgetByHidNeeded = !!existingWidgetHid && !existingWidgetHid.startsWith('__tmp_');
    const widgetByHidQuery = useConfiguration<IFieldWidget>(
        widgetByHidNeeded ? `/fieldWidgets/${existingWidgetHid}` : undefined,
    );
    // Embedded widget on the field (e.g. structure modal's auto-sync inlined
    // it). Used as fallback when fetch + change-set + savedSnapshot are empty.
    //
    // ONLY in field-default-chooser mode (`existingWidgetHidOverride ===
    // undefined`). When the caller manages its own widget slot via an
    // override (column display widget, placement widget), the field's
    // `defaultDisplayWidget` / `defaultInputWidget` must NOT leak into the
    // selector — otherwise opening the chooser with no override yet would
    // load the field default, and editing would rewrite it instead of
    // creating a fresh independent override.
    const widgetFromField = useMemo<IFieldWidget | undefined>(() => {
        if (existingWidgetHidOverride !== undefined) return undefined;
        const loaded = field?.[widgetField];
        if (loaded && typeof loaded === 'object' && 'widgetType' in loaded
            && (loaded as IFieldWidget).widgetType) {
            return loaded as IFieldWidget;
        }
        return undefined;
    }, [field, widgetField, existingWidgetHidOverride]);
    // Unified resolver: change-set → savedSnapshot → embedded fallback.
    // Backend-fetch result fed in alongside the embedded shape so the chain
    // resolves whichever lands first.
    const loadedWidget = useResolvedWidget(
        existingWidgetHid ?? '',
        mode,
        widgetByHidQuery.data ?? widgetFromField,
    );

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

    // Layout-design modal — fullscreen, gives the LayoutDesigner +
    // ElementPlacer enough room on small displays. Toggled from Col 2 via
    // "Customize layout" / "Edit". The widget configuration mutates as the
    // user edits inside the modal; closing keeps the configuration intact.
    const [layoutModalOpen, setLayoutModalOpen] = useState(false);
    // Confirm dialog before "Use default layout" — the toggle wipes a
    // potentially complex slot mapping, so make the destructive action
    // explicit instead of single-click.
    const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

    const currentTypeHid: string | null = picked === undefined
        ? initialTypeHid
        : picked === null ? null : picked.typeHid;
    const currentConfig: IValues = picked === undefined
        ? initialConfig
        : picked === null ? ({} as IValues) : picked.config;

    // Stable temp-hid — allocated once on first push, reused across type switches
    // so DesignerSave's change set stays at one widget op per selector instance.
    const tempHidRef = useRef<TempHid | null>(null);
    const ensureTempHid = (): TempHid => {
        if (!tempHidRef.current) {
            tempHidRef.current = newTempHid(mode === 'input' ? 'inputWidget' : 'displayWidget');
        }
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
            nameMode,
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
            // Must mirror handleSelectType's nameMode — otherwise a config
            // edit re-derives the widget name in `default` shape
            // (`<field>…Default`), which collides with the field's default
            // widget name and makes the backend's name+bundle dedup UPDATE
            // the field default instead of keeping the override a fresh,
            // independently-named widget.
            nameMode,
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

    // ── Layout support detection ─────────────────────────────────────
    //
    // A widget supports custom layouts when its `configurationSchema` carries
    // a `layout` document field (the convention used by FieldDocumentDefault
    // and other layout-aware widgets). The layout config travels in the
    // widget's `configuration.layout = { layout: <hid>, slots: [...] }`.
    const supportsLayout = useMemo(() => {
        const layoutSchemaField = activeType?.configurationSchema?.layout as IField | undefined;
        return !!(
            layoutSchemaField
            && typeof layoutSchemaField === 'object'
            && 'fieldType' in layoutSchemaField
            && layoutSchemaField.fieldType === 'document'
        );
    }, [activeType]);

    // A widget supports per-variant overrides when its configurationSchema
    // carries a `variants` multiple field. Used by `DisplayBlockContent`
    // so the user can pick a display widget per block variant; the
    // BlockVariantsSection below renders the inline UI for it.
    const supportsVariants = useMemo(() => {
        const variantsSchemaField = activeType?.configurationSchema?.variants as IField | undefined;
        return !!(
            variantsSchemaField
            && typeof variantsSchemaField === 'object'
            && 'fieldType' in variantsSchemaField
            && variantsSchemaField.fieldType === 'multiple'
            && field?.fieldType === 'block'
        );
    }, [activeType, field]);

    // Strip `layout` (and `variants` when applicable) from the settings
    // schema/values — both are managed by dedicated UI sections elsewhere
    // in the chooser; rendering them as nested form fields in the
    // settings panel would just duplicate the UI and confuse the user.
    const settingsSchema = useMemo<ISchema | undefined>(() => {
        if (!activeType?.configurationSchema) return undefined;
        if (!supportsLayout && !supportsVariants) return activeType.configurationSchema as ISchema;
        const { layout: _omitL, variants: _omitV, ...rest } = activeType.configurationSchema as Record<string, IField>;
        return rest as ISchema;
    }, [activeType, supportsLayout, supportsVariants]);

    // For a multiple field, replace the generic `itemWidget` reference input in
    // the config form with a WidgetConfigurator scoped to the ITEMS field — so the
    // user picks from widgets valid for the item type instead of a flat
    // FieldWidget list.
    // Memoise on STABLE identity (field hid + items hid + mode), not the whole
    // `field` object. Committing the item widget flows a field:update back as a
    // fresh `field` reference; keying on the object would rebuild
    // `componentByPath` with a new component function, remounting the
    // ItemWidgetChooserButton — which would drop its `open` state and bounce the
    // user out of the just-opened item configurator. The captured `items`
    // definition is stable across those updates, so reading it here is safe.
    const overrideFieldHid = field?._hid ? getHid(field._hid as Parameters<typeof getHid>[0]) : '';
    const overrideItems = field?.fieldType === 'multiple' ? (field as IFieldMultiple).items : undefined;
    const overrideItemsHid = overrideItems
        ? (typeof overrideItems === 'string'
            ? overrideItems
            : ((overrideItems as IField)?._hid ? getHid((overrideItems as IField)._hid as Parameters<typeof getHid>[0]) : ''))
        : '';
    const configOverrides = useMemo<IFormOverrides | undefined>(() => {
        if (field?.fieldType !== 'multiple') return undefined;
        const items = (field as IFieldMultiple).items;
        if (!items) return undefined;
        return {
            componentByPath: [[/^itemWidget$/, makeItemWidgetChooserButton(mode, items as IField | string)]],
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [overrideFieldHid, overrideItemsHid, mode]);
    const settingsValues = useMemo<IValues>(() => {
        if (!supportsLayout && !supportsVariants) return currentConfig;
        const { layout: _omitL, variants: _omitV, ...rest } = currentConfig as Record<string, unknown>;
        return rest as IValues;
    }, [currentConfig, supportsLayout, supportsVariants]);
    const hasConfigSchema = !!settingsSchema && Object.keys(settingsSchema).length > 0;

    // Current variants list from configuration. Read fresh per render so
    // the BlockVariantsSection always reflects the latest change-set.
    const currentVariants = useMemo<VariantOverride[]>(() => {
        const raw = (currentConfig as { variants?: unknown }).variants;
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((v): v is { element?: unknown; widget?: unknown } => !!v && typeof v === 'object')
            .map((v) => ({
                element: typeof v.element === 'string' ? v.element : getHid(v.element as Parameters<typeof getHid>[0]),
                widget: typeof v.widget === 'string' ? v.widget : getHid(v.widget as Parameters<typeof getHid>[0]),
            }))
            .filter((v) => v.element && v.widget);
    }, [currentConfig]);

    const handleVariantsChange = useCallback((next: VariantOverride[]) => {
        handleConfigChange({ ...currentConfig, variants: next } as IValues);
    }, [currentConfig]); // eslint-disable-line react-hooks/exhaustive-deps

    // Read current layout reference from the widget configuration. A non-empty
    // value means "custom layout active" — toggle is implicit through the
    // presence of this hid.
    const currentLayoutHid = useMemo<string | undefined>(() => {
        const cfg = (currentConfig as { layout?: { layout?: unknown } }).layout;
        if (!cfg?.layout) return undefined;
        if (typeof cfg.layout === 'string') return cfg.layout;
        if (typeof cfg.layout === 'object' && cfg.layout && '_hid' in cfg.layout) {
            return String((cfg.layout as { _hid: unknown })._hid);
        }
        return undefined;
    }, [currentConfig]);

    // Seed root for the One Column template — fetch eagerly so toggling on
    // doesn't have to wait. Falls back to a hardcoded stack root.
    const oneColumnQuery = useConfiguration<ILayout>(
        supportsLayout ? `/layouts/${DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID}` : undefined,
    );
    const seedRoot: ILayoutRegion = oneColumnQuery.data?.root ?? DOCUMENT_LAYOUT_FALLBACK_ROOT;
    // Full layouts list — used by `handleCustomPick` to look up the source
    // template's root when forking. Same fetch the LayoutChooser uses
    // inside DocumentLayoutPreview, but cached at this level too.
    const allLayoutsQuery = useConfiguration<ILayout[]>(
        supportsLayout ? '/layouts' : undefined,
    );
    const allLayouts = useMemo<ILayout[]>(() => allLayoutsQuery.data ?? [], [allLayoutsQuery.data]);
    const seedSlotId = useMemo<string>(() => {
        function findSlot(node: unknown): string | undefined {
            if (!node || typeof node !== 'object') return undefined;
            if ('slot' in node) return String(((node as { slot: { id: unknown } }).slot.id) ?? '');
            const list = (node as { elements?: unknown[] }).elements;
            if (Array.isArray(list)) {
                for (const el of list) {
                    const found = findSlot(el);
                    if (found) return found;
                }
            }
            return undefined;
        }
        return findSlot(seedRoot) ?? 'main';
    }, [seedRoot]);

    /** Toggle ON — point the widget config at the One Column template and
     *  open the fullscreen layout-design modal so the user has room to
     *  arrange placements. A template is a *reusable* layout doc; we don't
     *  clone it, just reference its hid. The structural elements palette is
     *  locked while a template is referenced — see DocumentLayoutPreview for
     *  the "Custom Layout" flow that forks on demand. */
    const handleCustomizeLayout = useCallback(() => {
        if (!field) return;
        // Only seed the layout config on first activation — re-clicks of the
        // "Edit" button keep the existing configuration and just reopen the
        // modal.
        const cfgLayout = (currentConfig as { layout?: { layout?: unknown } }).layout;
        if (!cfgLayout?.layout) {
            const subFields = ((field as { fields?: ISchema }).fields ?? {}) as ISchema;
            const slots = defaultSlotsForFields(subFields, seedSlotId);
            handleConfigChange({
                ...currentConfig,
                layout: { layout: DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID, slots },
            } as IValues);
        }
        setLayoutModalOpen(true);
    }, [field, seedSlotId, currentConfig]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Template chooser pick — swap the referenced template hid in widget
     *  configuration. Slot mapping travels along (slots reference field
     *  hids, not layout-specific). The LayoutDesigner inside
     *  `DocumentLayoutPreview` remounts via `key={hid}` and picks up the
     *  new template's root automatically. */
    const handleTemplateChange = useCallback((template: ILayout) => {
        const cfg = (currentConfig as { layout?: { slots?: ILayoutSlotMapping[] } }).layout;
        const subFields = ((field as IField & { fields?: ISchema })?.fields ?? {}) as ISchema;
        const slots = cfg?.slots ?? defaultSlotsForFields(subFields, seedSlotId);
        handleConfigChange({
            ...currentConfig,
            layout: { layout: String(template._hid), slots },
        } as IValues);
    }, [currentConfig, field, seedSlotId]); // eslint-disable-line react-hooks/exhaustive-deps

    /** "Custom Layout" pick — fork the currently-referenced template into a
     *  new layout doc owned by this widget. Switches the widget's layout-hid
     *  to the freshly-created doc's tempHid; LayoutDesigner remounts and is
     *  now editable (template flag is false). The previous reference (the
     *  template) stays untouched — that's the whole point. */
    const handleCustomPick = useCallback(() => {
        if (!field) return;
        const cfgLayout = (currentConfig as { layout?: { layout?: string; slots?: ILayoutSlotMapping[] } }).layout;
        const sourceHid = cfgLayout?.layout;
        // Find the source template's root in the templates list (or fall
        // back to the One Column seed root if we somehow can't resolve).
        const source = sourceHid
            ? (allLayouts.find((l) => String(l._hid) === sourceHid) ?? null)
            : null;
        // Normalize the forked root so every region carries `elements: []`
        // (schema invariant — see normalizeLayoutRoot).
        const sourceRoot = normalizeLayoutRoot(source?.root ?? seedRoot);
        const newLayoutHid = newTempHid('layout');
        pushChange({
            type: 'layout',
            op: {
                kind: 'create',
                tempHid: newLayoutHid,
                data: {
                    _hid: newLayoutHid,
                    type: 'layout',
                    bundle: field.bundle,
                    name: `${field.name}Layout`,
                    label: `${field.label} Layout`,
                    root: sourceRoot,
                    template: false,
                } as unknown as IValues,
            },
        });
        const subFields = ((field as IField & { fields?: ISchema }).fields ?? {}) as ISchema;
        const slots = cfgLayout?.slots ?? defaultSlotsForFields(subFields, seedSlotId);
        handleConfigChange({
            ...currentConfig,
            layout: { layout: newLayoutHid, slots },
        } as IValues);
    }, [field, currentConfig, allLayouts, seedRoot, seedSlotId, pushChange]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Toggle OFF — drop the `layout` key from widget configuration. */
    const handleResetLayout = useCallback(() => {
        const { layout: _omit, ...rest } = currentConfig as Record<string, unknown>;
        handleConfigChange(rest as IValues);
    }, [currentConfig]); // eslint-disable-line react-hooks/exhaustive-deps

    /** Layout editor → widget config slot updates. The layout doc itself is
     *  managed by `LayoutDesignerSync` inside `DocumentLayoutPreview`. */
    const handleSlotsChange = useCallback((slots: ILayoutSlotMapping[]) => {
        if (!currentLayoutHid) return;
        const layout = { layout: currentLayoutHid, slots };
        const cfgLayout = (currentConfig as { layout?: unknown }).layout;
        if (cfgLayout && typeof cfgLayout === 'object'
            && JSON.stringify(cfgLayout) === JSON.stringify(layout)) {
            return;
        }
        handleConfigChange({ ...currentConfig, layout } as IValues);
    }, [currentLayoutHid, currentConfig]); // eslint-disable-line react-hooks/exhaustive-deps

    // Stable widget hid for `DocumentLayoutPreview`. Once the user picks a
    // widget type (or one was already saved), this is set; before that the
    // layout-mode column simply isn't reachable (you can't have a layout
    // without a widget that references it).
    const layoutWidgetHid = existingWidgetHid ?? tempHidRef.current ?? undefined;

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
        <Box sx={{
            display: 'grid',
            // Layout-capable fields put a full FormDesigner-style layout
            // editor in Col 2; cap the outer columns at 300px so the canvas
            // gets the bulk of the dialog width.
            gridTemplateColumns: supportsLayout
                ? 'minmax(220px, 300px) 1fr minmax(220px, 300px)'
                : 'minmax(240px, 1fr) 2fr 2fr',
            gap: 2, minHeight: 400,
        }}>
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

            {/* Col 2: preview / layout editor (when active widget supports layout) */}
            <Box sx={{ borderRight: 1, borderColor: 'divider', pr: 2, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
                {previewReady && previewType ? (
                    <>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                            <Typography variant="subtitle2" sx={{ flexGrow: 1 }}>
                                {isDefault
                                    ? <><T>Default</T> · {previewType.label}</>
                                    : previewType.label}
                            </Typography>
                        </Box>
                        {previewType.description && !currentLayoutHid && (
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
                                    slotKey={`${getHid(previewType._hid)}::${isDefault ? 'default' : 'active'}::${currentLayoutHid ?? 'no-layout'}`}
                                    field={field}
                                    widget={previewWidget}
                                    mode={mode}
                                    initialValue={editedValue}
                                    onValueChange={setEditedValue}
                                />
                            )}
                        </Box>

                        {/* Display mode only: a stable input below the
                            preview so the user can enter test data. Slot
                            key is fixed so this input doesn't remount
                            when the display widget switches — the
                            in-progress value survives every switch.
                            Hidden when the host already provided a real
                            preview value (DisplayDesigner with picked
                            content) — that value flows in via
                            `initialValue` above and is what the user
                            wants to see, no manual test-input needed. */}
                        {mode === 'display' && field && previewValue === undefined && (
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

                {/* Fullscreen layout-design modal — the LayoutDesigner +
                    ElementPlacer stack mounts here so the user has the entire
                    viewport to work with. Closing the modal keeps the widget's
                    layout configuration intact; the Edit button reopens it. */}
                {supportsLayout && currentLayoutHid && layoutWidgetHid && field && (
                    <Dialog
                        open={layoutModalOpen}
                        onClose={() => setLayoutModalOpen(false)}
                        fullScreen
                    >
                        <DialogTitle
                            sx={{
                                display: 'flex', alignItems: 'center', gap: 1,
                                borderBottom: 1, borderColor: 'divider',
                                py: 1.5,
                            }}
                        >
                            <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
                                <T>Layout</T>
                                <Typography component="span" variant="caption" sx={{ ml: 1, color: 'text.secondary' }}>
                                    · {field.label}
                                </Typography>
                            </Typography>
                            <IconButton size="small" onClick={() => setLayoutModalOpen(false)}>
                                <CloseIcon />
                            </IconButton>
                        </DialogTitle>
                        <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
                            <DocumentLayoutPreview
                                parentField={field}
                                widgetHid={layoutWidgetHid}
                                layoutHid={currentLayoutHid}
                                onSlotsChange={handleSlotsChange}
                                // The referenced layout hid IS the active
                                // template hid (templates are reused, not
                                // forked). DocumentLayoutPreview filters
                                // it against the templates list — passes
                                // through `undefined` for custom layouts.
                                pickedTemplateHid={currentLayoutHid}
                                onTemplatePick={handleTemplateChange}
                                onCustomPick={handleCustomPick}
                                mode={mode}
                            />
                        </DialogContent>
                    </Dialog>
                )}

                {/* "Use default layout" confirm — the toggle drops the slot
                    mapping entirely; make it explicit so a misclick doesn't
                    erase a complex layout. */}
                <Dialog open={resetConfirmOpen} onClose={() => setResetConfirmOpen(false)} maxWidth="xs">
                    <DialogTitle><T>Discard custom layout?</T></DialogTitle>
                    <DialogContent>
                        <Typography variant="body2">
                            <T>The current layout selection and slot mapping will be removed. Sub-fields will fall back to the default stacked rendering.</T>
                        </Typography>
                    </DialogContent>
                    <DialogActions>
                        <Button onClick={() => setResetConfirmOpen(false)}><T>Keep layout</T></Button>
                        <Button
                            color="error"
                            variant="contained"
                            onClick={() => { handleResetLayout(); setResetConfirmOpen(false); }}
                        >
                            <T>Discard</T>
                        </Button>
                    </DialogActions>
                </Dialog>
            </Box>

            {/* Col 3: settings form (only meaningful for explicit widget pick) */}
            <Box sx={{ pl: 1 }}>
                {activeType && (hasConfigSchema || supportsVariants) ? (
                    <>
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                            <T>Widget Settings</T>
                        </Typography>
                        <Divider sx={{ my: 2 }} />
                        {hasConfigSchema && settingsSchema && (
                            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', p: 2 }}>
                                {/* ConfigContext declares — schema-only — exactly the
                                    contracts the designed runtime will have, so the pill
                                    picker offers those and not the config form's own
                                    `formValues`. `OuterFieldDataContext` publishes the
                                    host field's subfields (as `documentValues` for
                                    document/block hosts, `referencedContent` for reference
                                    hosts); the runtime widget resolves the SAME key
                                    against its live value (see FieldDocumentContent). */}
                                <ConfigContext provides={configContracts}>
                                <DataContextProvider contextName="widgetConfig">
                                    {field && <OuterFieldDataContext field={field} previewValue={previewValue} />}
                                    <Form
                                        key={getHid(activeType._hid)}
                                        hid="widgetConfig"
                                        name="widgetConfig"
                                        schema={settingsSchema}
                                        values={settingsValues}
                                        actionRef={configActionRef}
                                        overrides={configOverrides}
                                        allowDataInput
                                        onChange={(changed) => {
                                            // Preserve `layout` (Col 2) and `variants`
                                            // (BlockVariantsSection below) alongside
                                            // the form's other settings — both are
                                            // managed by dedicated UI and would
                                            // otherwise be dropped from the next
                                            // widget op.
                                            const cfg = currentConfig as { layout?: unknown; variants?: unknown };
                                            const next = { ...changed } as IValues;
                                            if (cfg.layout !== undefined) (next as Record<string, unknown>).layout = cfg.layout;
                                            if (cfg.variants !== undefined) (next as Record<string, unknown>).variants = cfg.variants;
                                            handleConfigChange(next);
                                        }}
                                    />
                                </DataContextProvider>
                                </ConfigContext>
                            </Box>
                        )}
                        {supportsVariants && field && (
                            <Box sx={{ mt: hasConfigSchema ? 2 : 0 }}>
                                <Typography
                                    variant="caption"
                                    sx={{ color: 'text.secondary', textTransform: 'uppercase', fontWeight: 600, display: 'block', mb: 1 }}
                                >
                                    <T>Block Variants</T>
                                </Typography>
                                <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, bgcolor: 'background.default', p: 2 }}>
                                    <BlockVariantsSection
                                        field={field}
                                        outerWidgetHid={existingWidgetHid ?? tempHidRef.current ?? ''}
                                        variants={currentVariants}
                                        onChange={handleVariantsChange}
                                        mode={mode}
                                    />
                                </Box>
                            </Box>
                        )}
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
                {/* Layout editor entry — its own section under the widget
                    settings, mirroring the "Widget Settings" header treatment. */}
                {supportsLayout && activeType && field && (
                    <Box sx={{ mt: 2 }}>
                        <Typography variant="subtitle2" sx={{ mb: 1 }}>
                            <T>Layout</T>
                        </Typography>
                        <Divider sx={{ my: 2 }} />
                        {currentLayoutHid ? (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <Button
                                    fullWidth
                                    variant="outlined"
                                    startIcon={<EditIcon fontSize="small" />}
                                    onClick={() => setLayoutModalOpen(true)}
                                >
                                    <T>Edit layout</T>
                                </Button>
                                <Button
                                    fullWidth
                                    size="small"
                                    color="inherit"
                                    onClick={() => setResetConfirmOpen(true)}
                                    sx={{ color: 'text.secondary' }}
                                >
                                    <T>Use default layout</T>
                                </Button>
                            </Box>
                        ) : (
                            <Button
                                fullWidth
                                variant="outlined"
                                startIcon={<ViewQuiltIcon fontSize="small" />}
                                onClick={handleCustomizeLayout}
                            >
                                {mode === 'display' ? <T>Customize Document Display</T> : <T>Customize Document Input</T>}
                            </Button>
                        )}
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

export function InputWidgetConfigurator(props: Omit<WidgetConfiguratorProps, 'mode'>) {
    return <WidgetConfigurator {...props} mode="input" />;
}

export function DisplayWidgetConfigurator(props: Omit<WidgetConfiguratorProps, 'mode'>) {
    return <WidgetConfigurator {...props} mode="display" />;
}

/**
 * Registers the outer host field as the `field` data context so that
 * DataInput pill pickers rendered inside the widget config form (e.g. the
 * `template` option on `DisplayDocumentContent`) can pick the document's
 * own subfields. The same context key is consumed by the runtime widget,
 * which resolves expressions against the live `value` instead — see
 * `FieldDocumentContent`.
 *
 * No-op for fields that don't carry a `fields` map (only Document/Block
 * hosts have subfields worth offering as pills).
 */
/** How many reference levels to expand into the pill schema (so chains like
 *  `referencedContent:/products/title` are offered). Bounded + cycle-guarded. */
const REFERENCE_EXPAND_DEPTH = 2;

/**
 * Expand a schema's reference (and backwards-reference) fields by inlining the
 * target entity's schema under the field's `fields` — `eachFieldDeep` (used by
 * the pill picker) then recurses into it and offers nested paths. Bounded by
 * `depth`, cycle-guarded by referenced content-type.
 */
async function expandReferenceSchema(
    schema: ISchema,
    depth: number,
    visited: Set<string>,
    fetchEntity: (bundle: string, entity: string) => Promise<IEntity | undefined>,
): Promise<ISchema> {
    if (depth <= 0) return schema;
    const out: ISchema = {};
    for (const [name, field] of Object.entries(schema)) {
        const refType = (field as IFieldReference).reference?.type;
        const parts = refType ? refType.split('__') : [];
        if (refType && parts[0] === 'Content' && parts.length === 3 && !visited.has(refType)) {
            const childEntity = await fetchEntity(parts[1], parts[2]);
            const childSchema = childEntity?.fields as ISchema | undefined;
            if (childSchema && Object.keys(childSchema).length > 0) {
                const expandedChild = await expandReferenceSchema(
                    childSchema, depth - 1, new Set([...visited, refType]), fetchEntity);
                out[name] = { ...(field as object), fields: expandedChild } as unknown as ISchema[string];
                continue;
            }
        }
        out[name] = field;
    }
    return out;
}

function OuterFieldDataContext({ field, previewValue }: { field: IField; previewValue?: unknown }) {
    // For a `multiple` host the pills should describe each ITEM, so resolve the
    // schema from `field.items` (a multiple-text widget composes per-item text).
    const effectiveField = (field.fieldType === 'multiple' && field.items && typeof field.items === 'object')
        ? (field.items as IField)
        : field;
    // Publish under the SAME key the runtime widget resolves: `documentValues`
    // for a document/block host (its own sub-values), `referencedContent` for a
    // reference host (the foreign entity). Keeps designer pills and runtime
    // resolution consistent.
    const contract = (effectiveField.fieldType === 'document' || effectiveField.fieldType === 'block')
        ? documentValues
        : referencedContent;
    const { setContext } = usePublishContext(contract);
    const queryClient = useQueryClient();
    const [expandedSchema, setExpandedSchema] = useState<ISchema | undefined>(undefined);
    const previewValues = useMemo(
        () => (previewValue && typeof previewValue === 'object' ? previewValue as IValues : {}),
        [previewValue],
    );
    // Document/Block hosts carry `fields` directly; reference (and backwards-
    // reference) hosts point at a target entity whose schema we have to fetch.
    // Both carry `reference.type`. We always call the hook (with a
    // possibly-undefined url) to keep Hook order stable across fieldType
    // switches inside the chooser.
    const directSchema = (effectiveField as IField & { fields?: ISchema }).fields;
    const referenceParts = (effectiveField.fieldType === 'reference' || effectiveField.fieldType === 'referenceBackwards')
        ? ((effectiveField as IFieldReference).reference?.type?.split('__') ?? [])
        : [];
    const referenceUrl = referenceParts[0] === 'Content' && referenceParts.length === 3
        ? `/entities/${referenceParts[1]}/${referenceParts[2]}`
        : undefined;
    const { data: referencedEntity } = useConfiguration<IEntity>(referenceUrl);
    const baseSchema = directSchema ?? (referencedEntity?.fields as ISchema | undefined);

    // Expand the referenced entity's own reference fields a few levels deep so
    // the pill picker offers chained paths (`/products/title`). Imperative
    // fetches (queryClient) keep this off the hook path during the recursion.
    useEffect(() => {
        if (!baseSchema || Object.keys(baseSchema).length === 0) {
            setExpandedSchema(undefined);
            return;
        }
        let cancelled = false;
        const fetchEntity = async (bundle: string, entity: string): Promise<IEntity | undefined> => {
            try {
                return await queryClient.fetchQuery<IEntity>({
                    queryKey: [`/entities/${bundle}/${entity}`],
                    staleTime: 1000 * 60 * 5,
                });
            } catch {
                return undefined;
            }
        };
        (async () => {
            const expanded = await expandReferenceSchema(baseSchema, REFERENCE_EXPAND_DEPTH, new Set(), fetchEntity);
            if (!cancelled) setExpandedSchema(expanded);
        })();
        return () => { cancelled = true; };
    }, [baseSchema, queryClient]);

    useEffect(() => {
        if (expandedSchema && Object.keys(expandedSchema).length > 0) {
            setContext(previewValues, expandedSchema);
        }
    }, [expandedSchema, previewValues, setContext]);
    return null;
}

// ── Helpers ──────────────────────────────────────────────────────────

/** True for widget types backed by the user-specific reference renderer —
 *  `referenceUserInput`, `referenceUserDisplay`, `referenceUsersInput`,
 *  `referenceUsersDisplay`. Those crash at render time when the host
 *  field's `reference.type` is not `Content__system__users`, so they're
 *  hidden from the chooser outside that scope. */
function isUserReferenceWidgetName(name: string | undefined): boolean {
    return !!name && /^referenceUsers?(Input|Display)$/.test(name);
}

/** Wire format for the widget object sent to the backend. */
function buildWidgetValue(opts: {
    existingHid?: string;
    fieldName: string;
    fieldBundle: string;
    widgetTypeName: string;
    widgetTypeLabel: string;
    widgetTypeHid: string;
    configuration: IValues;
    nameMode?: WidgetNameMode;
}) {
    // Variant naming: widget-type names commonly end in "Default" (e.g.
    // `multipleInputDefault`), which is misleading when the widget being
    // created is actually a per-placement override, not the field's default.
    // Strip the trailing "Default" and tag with "Variant" so the auto-name
    // reflects its real role: e.g. `contentBlocksMultipleInputVariant`.
    const typeName = opts.nameMode === 'variant'
        ? opts.widgetTypeName.replace(/Default$/, '')
        : opts.widgetTypeName;
    const tail = opts.nameMode === 'variant' ? 'Variant' : '';
    const name = `${opts.fieldName}${typeName.charAt(0).toUpperCase()}${typeName.slice(1)}${tail}`;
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


export type { WidgetTypeEntry };
