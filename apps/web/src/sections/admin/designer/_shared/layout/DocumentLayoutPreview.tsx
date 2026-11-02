import type { FieldDesignMode, IField, IFieldWidget, ILayout, ILayoutCondition, ILayoutRegion, ILayoutSlotMapping, ISchema, IValues, LabelPlacement } from 'herp-types';
import { Box, IconButton, Link, Tab, Tabs, Tooltip, Typography } from '@mui/material';
import TuneIcon from '@mui/icons-material/Tune';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { isEqual } from 'lodash';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import T from '../../../../../components/translation/Translation';
import useConfiguration from '../../../../../utils/useConfiguration';
import { getHid } from '../../../../../utils/helper';
import LayoutDesigner, {
    LayoutDesignerCanvas,
    LayoutDesignerSettings,
} from './LayoutDesigner';
import { LayoutPaletteItems } from './LayoutPaletteItems';
import { DeleteDropZone } from '../../layouts/LayoutDesignerBottomBar';
import {
    useLayoutDesignerDispatch,
    useLayoutDesignerState,
} from '../../layouts/LayoutDesignerContext';
import ElementPlacer, { type ElementPlacerAction, useElementPlacer } from './ElementPlacer';
import { useChange, useDesignerSave, useSavedSnapshot } from '../save/DesignerSave';
import { useResolvedWidget } from '../field/useResolved';
import { SelectionProvider, useSelection } from '../SelectionContext';
import { type FieldTypes } from '../../../fields/fieldsEmptyData';
import { createNewSubField } from '../save/subFieldFactory';
import { collectTempCreatesToCancel } from '../save/cancelTempCreates';
import LayoutChooser from './LayoutChooser';
import { FieldsPalette } from '../field/FieldsPalette';
import { FieldChip } from '../field/FieldChip';
import {
    fieldPlacementElement,
    placedFieldHid,
    type PlacedField,
} from './placedField';
import { getSlotElementKind, normalizeSlotElementRefs } from '../../../../../components/layout/elementUtils';
import FieldEdit from '../field/FieldEdit';
import { asSlotElementBlock } from '../../../../../components/layout/elementUtils';

/**
 * @file Layout-aware preview for layout-capable widgets (FieldDocumentDefault and
 * peers). Mirrors the FormDesigner composition — the same `LayoutDesigner +
 * ElementPlacer` stack, the same FieldsPalette / FieldChip / sidebar tabs —
 * just wired against a widget's `configuration.layout` instead of a form's
 * `layouts[main]`. Sub-fields come from `parentField.fields`; new sub-field
 * adds push `field:create + parent.field:update` so the structure modal
 * (and the parent's embedded `fields` map) reflect them automatically.
 *
 * Reusing the formDesigner palette/chip/sidebar pieces directly keeps both
 * surfaces visually + behaviourally identical: drag-from-palette, click-to-
 * select, layout-element placement, advanced-mode toggle, etc. Page areas are
 * left out of the palette: a widget's embedded layout is never a page.
 *
 * Wire format the host (e.g. WidgetConfigurator) commits back via
 * `onSlotsChange`:
 *   widget.configuration.layout = {
 *     layout: <layoutHid>,
 *     slots:  [{ slotId, element }, …]   // element = sub-field hid
 *   }
 */

/** Default template hid — One Column layout from the standard config set. */
export const DOCUMENT_LAYOUT_DEFAULT_TEMPLATE_HID = 'Layout.70866b7a6a08f4edbfecbce8';
/** Fallback root used when the template fetch fails or is mid-load. */
const FALLBACK_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

export interface DocumentLayoutPreviewProps {
    /** Parent field that owns the widget being layout-edited. Sub-fields
     *  rendered on the canvas come from `parentField.fields`. */
    parentField: IField;
    /** Hid of the widget whose `configuration.layout` drives this preview.
     *  Used to read existing slot data; updates flow back via `onSlotsChange`. */
    widgetHid: string;
    /** Hid of the layout doc currently referenced by the widget. */
    layoutHid: string;
    /** Editor context:
     *    - `'input'`   (default) — FormDesigner sub-flow. Canvas chips
     *      render the field's input widget preview, right sidebar mounts
     *      the full FieldEdit, palette offers a `New` tab for creating
     *      sub-fields.
     *    - `'display'` — DisplayDesigner sub-flow. Canvas chips render
     *      the display widget, sidebar mounts the trimmed FieldEdit
     *      (display mode), palette is existing-only.
     */
    mode?: 'input' | 'display';
    /**
     * Called whenever the user moves placements around the canvas. The host
     * is responsible for folding the new slot mapping into the widget's
     * `configuration.layout.slots`. Keeping this as a callback (rather than a
     * direct `inputWidget:update` push) lets the host stay the single source
     * of truth for widget configuration — important when the host (e.g.
     * `WidgetConfigurator`) holds local picked-state alongside DesignerSave.
     */
    onSlotsChange: (slots: ILayoutSlotMapping[]) => void;
    /**
     * Hid of the template the widget currently references. Used to highlight
     * the active template card in `<LayoutChooser>`. Pass `undefined` when
     * the widget references a custom (non-template) layout doc — the chooser
     * then highlights its "Custom Layout" entry instead.
     */
    pickedTemplateHid?: string;
    /**
     * Called when the user picks a template card. The host should swap the
     * widget configuration's layout-hid to the picked template's hid (the
     * `<LayoutDesigner>` remounts via `key={hid}` and reads the new root).
     */
    onTemplatePick?: (template: ILayout) => void;
    /**
     * Called when the user picks "Custom Layout" in the chooser. The host
     * should fork a new layout doc (typically from the currently-referenced
     * template's root), point the widget at it, and let the user edit
     * structural elements. If absent, "Custom Layout" is read-only.
     */
    onCustomPick?: () => void;
}

export default function DocumentLayoutPreview({
    parentField, widgetHid, layoutHid, onSlotsChange,
    pickedTemplateHid, onTemplatePick, onCustomPick, mode = 'input',
}: DocumentLayoutPreviewProps) {
    // ── Resolve widget + layout doc from local scopes ────────────────
    //
    // Widget data is needed only as a sanity check (we render the layout
    // editor regardless once a layoutHid is set) — but if the widget
    // disappears mid-flight we fall back to a friendly message.
    const embeddedWidget = useMemo<IFieldWidget | undefined>(() => {
        const ref = mode === 'display'
            ? parentField.defaultDisplayWidget
            : parentField.defaultInputWidget;
        if (ref && typeof ref === 'object' && 'widgetType' in ref) return ref as IFieldWidget;
        return undefined;
    }, [parentField, mode]);
    // Fetch the widget by hid when it isn't embedded on the parent field — a
    // saved item widget (e.g. a document's own defaultDisplayWidget) that isn't
    // carried in the designer store or embedded here would otherwise stay
    // unresolved, and the "pick a widget first" fallback would wrongly block
    // layout editing. Mirrors FieldEdit / WidgetConfigurator. Temp hids live
    // only in the change-set, so skip the fetch for those.
    const widgetFetch = useConfiguration<IFieldWidget>(
        widgetHid && !embeddedWidget && !widgetHid.startsWith('__tmp_') ? `/fieldWidgets/${widgetHid}` : undefined,
    );
    const widget = useResolvedWidget(widgetHid, mode, embeddedWidget ?? widgetFetch.data ?? undefined);

    const layoutChange = useChange('layout', layoutHid);
    const layoutSaved = useSavedSnapshot<ILayout>('layout', layoutHid);
    const layoutFromScope = useMemo<ILayout | undefined>(() => {
        if (layoutChange?.kind === 'create') {
            return { ...(layoutChange.data as ILayout), _hid: layoutChange.tempHid };
        }
        if (layoutChange?.kind === 'update') {
            return { ...(layoutChange.data as ILayout), _hid: layoutChange.hid };
        }
        if (layoutSaved) return { ...layoutSaved, _hid: layoutHid } as ILayout;
        return undefined;
    }, [layoutChange, layoutSaved, layoutHid]);
    const layoutFetch = useConfiguration<ILayout>(
        layoutHid && !layoutFromScope && !layoutHid.startsWith('__tmp_')
            ? `/layouts/${layoutHid}`
            : undefined,
    );
    const layoutData = layoutFromScope ?? layoutFetch.data;

    // Templates list for the chooser (filtered to `template: true`).
    const layoutsQuery = useConfiguration<ILayout[]>('/layouts');
    const allLayouts = useMemo<ILayout[]>(() => layoutsQuery.data ?? [], [layoutsQuery.data]);
    const templates = useMemo<ILayout[]>(() => allLayouts.filter((l) => l.template), [allLayouts]);
    // Highlight in the chooser. Resolve to a template hid only if the
    // candidate matches a real template — otherwise pass `undefined` so
    // `<LayoutChooser>` highlights its "Custom Layout" entry.
    const currentTemplateHid = useMemo<string | undefined>(() => {
        const candidate = pickedTemplateHid ?? (layoutData?.template ? String(layoutData._hid) : undefined);
        if (!candidate) return undefined;
        return templates.some((t) => String(t._hid) === candidate) ? candidate : undefined;
    }, [pickedTemplateHid, layoutData, templates]);

    // Editability — a referenced *template* is shared, so structural edits
    // would corrupt it for everyone. Flip to read-only mode in that case.
    // A *custom* layout doc (template !== true) is owned by this widget and
    // freely editable.
    const editable = !layoutData?.template;

    // ── Sub-field source + initial placements ────────────────────────
    const fields = (parentField.fields ?? {}) as ISchema;
    const subFieldsList = useMemo<IField[]>(() => {
        const out: IField[] = [];
        for (const sub of Object.values(fields)) {
            if (sub && typeof sub === 'object' && '_hid' in sub) out.push(sub as IField);
        }
        return out;
    }, [fields]);
    const fieldsByHid = useMemo<Record<string, IField>>(() => {
        const out: Record<string, IField> = {};
        for (const f of subFieldsList) {
            out[String(f._hid)] = f;
        }
        return out;
    }, [subFieldsList]);

    // Seed placer state from current widget slot config — `widget.configuration.layout.slots`.
    // `slot.element` may be a Block (post-migration) or a legacy hid string;
    // `asSlotElementBlock` normalizes both. Widget configs only carry `field`
    // and `embeddedLayout` placements today.
    const widgetSlots = useMemo<Array<{ slotId: string; element: string; fieldDesign?: FieldDesignMode; labelPlacement?: LabelPlacement; condition?: ILayoutCondition; widget?: string }>>(() => {
        const cfg = widget?.configuration as { layout?: { slots?: Array<ILayoutSlotMapping> } } | undefined;
        const raw = cfg?.layout?.slots ?? [];
        return raw
            .map((s) => {
                const block = asSlotElementBlock(s.element as ILayoutSlotMapping['element']);
                const ref = block.field?.fieldReference
                    ?? block.embeddedLayout?.embeddedReference;
                const element = typeof ref === 'string'
                    ? ref
                    : ref
                        ? getHid(ref as Parameters<typeof getHid>[0])
                        : '';
                // Carry the per-placement overrides so field-design / label placement / visibility
                // (and any widget override) survive the round-trip into placer
                // state and back out through DocumentLayoutSync.
                return {
                    slotId: String(s.slotId),
                    element,
                    fieldDesign: s.fieldDesign ?? undefined,
                    labelPlacement: s.labelPlacement ?? undefined,
                    condition: s.condition ?? undefined,
                    widget: typeof s.widget === 'string' ? s.widget : undefined,
                };
            })
            .filter((s) => s.slotId && s.element);
    }, [widget]);

    const initialPlacements = useMemo(() => {
        const elements: PlacedField[] = [];
        const assignments: Record<string, string[]> = {};
        let counter = 0;
        for (const slot of widgetSlots) {
            const sub = fieldsByHid[slot.element];
            const id = `placed-${++counter}`;
            elements.push({
                id,
                element: fieldPlacementElement(slot.element),
                ...(sub?.name ? { fieldName: sub.name } : {}),
                label: sub?.label,
                ...(slot.fieldDesign ? { fieldDesign: slot.fieldDesign } : {}),
                ...(slot.labelPlacement ? { labelPlacement: slot.labelPlacement } : {}),
                ...(slot.condition ? { condition: slot.condition } : {}),
                ...(slot.widget ? { widget: slot.widget } : {}),
            });
            (assignments[slot.slotId] ??= []).push(id);
        }
        return { initialElements: elements, initialSlotAssignments: assignments };
    }, [widgetSlots, fieldsByHid]);

    if (!widget) {
        return (
            <Box sx={{ p: 3, display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                <Typography variant="body2" color="text.secondary">
                    <T>Pick an input widget for this field first to enable layout editing.</T>
                </Typography>
            </Box>
        );
    }

    return (
        <SelectionProvider>
            <DocumentLayoutPreviewInner
                parentField={parentField}
                fields={fields}
                fieldsByHid={fieldsByHid}
                subFieldsList={subFieldsList}
                templates={templates}
                currentTemplateHid={currentTemplateHid}
                layoutHid={layoutHid}
                layoutData={layoutData}
                editable={editable}
                initialElements={initialPlacements.initialElements}
                initialSlotAssignments={initialPlacements.initialSlotAssignments}
                onSlotsChange={onSlotsChange}
                onTemplatePick={onTemplatePick}
                onCustomPick={onCustomPick}
                mode={mode}
            />
        </SelectionProvider>
    );
}

// ── Inner: needs `useDesignerSave` from the surrounding scope, so it
//    sits inside <SelectionProvider> as its own component to keep the
//    palette-drop handler stable across re-renders. ─────────────────────

function DocumentLayoutPreviewInner({
    parentField, fields, fieldsByHid, subFieldsList,
    templates, currentTemplateHid, layoutHid, layoutData, editable,
    initialElements, initialSlotAssignments,
    onSlotsChange, onTemplatePick, onCustomPick, mode,
}: {
    parentField: IField;
    fields: ISchema;
    fieldsByHid: Record<string, IField>;
    subFieldsList: IField[];
    templates: ILayout[];
    currentTemplateHid?: string;
    layoutHid: string;
    layoutData?: ILayout;
    editable: boolean;
    initialElements: PlacedField[];
    initialSlotAssignments: Record<string, string[]>;
    onSlotsChange: (slots: ILayoutSlotMapping[]) => void;
    onTemplatePick?: (template: ILayout) => void;
    onCustomPick?: () => void;
    mode: 'input' | 'display';
}) {
    const { pushChange, getChanges } = useDesignerSave();

    // Live parent — merge any pending update for the parent so we don't blow
    // away edits from FieldEdit ABOVE the widget chooser when we push a
    // fields-only update from inside this component.
    const parentHid = String(parentField._hid);
    const parentChange = useChange('field', parentHid);
    const liveParent = useMemo<IField & { fields?: ISchema }>(() => {
        if (parentChange?.kind === 'update') {
            return { ...parentField, ...(parentChange.data as Partial<IField>) } as IField & { fields?: ISchema };
        }
        if (parentChange?.kind === 'create') {
            return { ...(parentChange.data as IField), _hid: parentChange.tempHid } as IField & { fields?: ISchema };
        }
        return parentField as IField & { fields?: ISchema };
    }, [parentField, parentChange]);
    const liveFields = (liveParent.fields ?? {}) as ISchema;

    const handlePaletteDrop = useCallback((
        activeData: Record<string, unknown>,
        slotId: string,
        index: number | undefined,
        dispatch: (action: ElementPlacerAction) => void,
    ) => {
        // Existing sub-field — payload carries `fieldHid`.
        const existingHid = typeof activeData.fieldHid === 'string'
            ? (activeData.fieldHid as string)
            : undefined;
        if (existingHid && fieldsByHid[existingHid]) {
            const placedId = `placed-${Math.floor(Math.random() * 1e9).toString(36)}`;
            const field = fieldsByHid[existingHid];
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    element: fieldPlacementElement(existingHid),
                    ...(field?.name ? { fieldName: field.name } : {}),
                    label: field?.label,
                },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
            return;
        }

        // Display-mode never creates new sub-fields (structural edits are
        // owned by the FormDesigner). Silently ignore `isNew` drops.
        if (mode === 'display') return;

        // New field from the type palette — `NewFieldDraggable` payload.
        if (activeData.isNew && typeof activeData.fieldType === 'string') {
            const made = createNewSubField(
                activeData.fieldType as FieldTypes,
                parentField.bundle,
                new Set(Object.keys(liveFields)),
            );
            if (!made) return;
            const { tempHid, key, data, extraChanges } = made;

            // Companion creates (e.g. items of a new FieldMultiple) must
            // land in the change-set BEFORE the parent so DesignerSave's
            // dependency sort saves them first.
            for (const extra of extraChanges) pushChange(extra);

            pushChange({
                type: 'field',
                op: { kind: 'create', tempHid, data: data as unknown as IValues },
            });
            // Parent's embedded `fields` map — spread `liveParent`, not the
            // (possibly stale) prop — so unrelated parent edits (label, etc.)
            // from the FieldEdit above survive the merge. P4 keeps the
            // embedded shape and provides live updates via the change-set
            // overlay in `useResolvedField`.
            pushChange({
                type: 'field',
                op: {
                    kind: 'update',
                    hid: parentHid,
                    data: {
                        ...liveParent,
                        fields: { ...liveFields, [key]: data },
                    } as unknown as IValues,
                },
            });

            const placedId = `placed-${Math.floor(Math.random() * 1e9).toString(36)}`;
            dispatch({
                type: 'PLACED_SET',
                element: {
                    id: placedId,
                    element: fieldPlacementElement(tempHid),
                    fieldName: key,
                    label: data.label,
                },
            } as ElementPlacerAction);
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: placedId, index });
        }
    }, [pushChange, parentField, parentHid, liveParent, liveFields, fieldsByHid, mode]);

    return (
        <LayoutDesigner hid={layoutHid} data={layoutData} editable={editable}>
            <ElementPlacer<PlacedField>
                initialElements={initialElements}
                initialSlotAssignments={initialSlotAssignments}
                renderElement={(el) => {
                    const fHid = placedFieldHid(el);
                    return (
                        <FieldChip
                            placement={el}
                            field={fHid ? fieldsByHid[fHid] : undefined}
                        />
                    );
                }}
                onPaletteDrop={handlePaletteDrop}
                onPlacedDelete={(element) => {
                    // Cancel a *new* sub-field's create + any nested sub-resource
                    // creates when its placement gets dropped on the delete-zone.
                    // Existing (real-hid) fields aren't touched. The
                    // EmbeddedSubFieldsSync below picks up the cancellation on
                    // its next pass and removes the orphan entry from
                    // `parent.fields[key]`. Only `field` variants can carry a
                    // tempHid create here.
                    const fHid = placedFieldHid(element);
                    if (!fHid) return;
                    const toCancel = collectTempCreatesToCancel('field', fHid, getChanges());
                    for (const { type, hid } of toCancel) {
                        pushChange({ type, op: { kind: 'delete', hid } });
                    }
                }}
            >
                <DocumentLayoutSync onSlotsChange={onSlotsChange} />
                <DocumentLayoutEditor
                    subFields={subFieldsList}
                    bundle={parentField.bundle}
                    templates={templates}
                    currentTemplateHid={currentTemplateHid}
                    layoutHid={layoutHid}
                    layoutData={layoutData}
                    editable={editable}
                    onTemplatePick={onTemplatePick}
                    onCustomPick={onCustomPick}
                    mode={mode}
                />
            </ElementPlacer>
        </LayoutDesigner>
    );
}


// ── Inner editor: 3-pane FormDesigner-style UI ────────────────────────

function DocumentLayoutEditor({
    subFields, bundle, templates, currentTemplateHid, layoutHid: _layoutHid, layoutData,
    editable, onTemplatePick, onCustomPick, mode,
}: {
    subFields: IField[];
    bundle: string;
    templates: ILayout[];
    currentTemplateHid?: string;
    layoutHid: string;
    layoutData?: ILayout;
    editable: boolean;
    onTemplatePick?: (template: ILayout) => void;
    onCustomPick?: () => void;
    mode: 'input' | 'display';
}) {
    const { selection } = useSelection();
    const { selectedPath, advancedMode } = useLayoutDesignerState();
    const layoutDispatch = useLayoutDesignerDispatch();
    const [tab, setTab] = useState<'fields' | 'layout'>('fields');
    const [chooserOpen, setChooserOpen] = useState(false);


    // Templates are reused, not forked — picking one just delegates to the
    // host which swaps the referenced hid in widget configuration. The
    // surrounding LayoutDesigner remounts automatically because its `key`
    // is the layout hid and the widget config (= layoutHid prop) changed.
    const handleSelectTemplate = useCallback((template: ILayout) => {
        onTemplatePick?.(template);
    }, [onTemplatePick]);

    const handleSelectCustom = useCallback(() => {
        onCustomPick?.();
    }, [onCustomPick]);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            {/* Toolbar — template chooser + advanced-mode toggle. No Save
                button: the host (WidgetConfigurator) commits widget state. */}
            <Box
                sx={{
                    display: 'flex', alignItems: 'center', gap: 1,
                    px: 1, py: 0.5, borderBottom: 1, borderColor: 'divider',
                    bgcolor: 'background.paper',
                }}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <Tooltip title={<T>Choose template</T>}>
                    <IconButton size="small" onClick={() => setChooserOpen(true)}>
                        <ViewQuiltIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                <Tooltip title={<T>Advanced mode</T>}>
                    <IconButton
                        size="small"
                        onClick={() => layoutDispatch({ type: 'TOGGLE_ADVANCED' })}
                        color={advancedMode ? 'primary' : 'default'}
                    >
                        <TuneIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                <Typography variant="caption" color="text.secondary" sx={{ ml: 'auto' }}>
                    {layoutData?.label ?? <T>Custom Layout</T>}
                </Typography>
            </Box>

            <LayoutChooser
                open={chooserOpen}
                onClose={() => setChooserOpen(false)}
                templates={templates}
                currentTemplateHid={currentTemplateHid}
                onSelectTemplate={handleSelectTemplate}
                onSelectCustom={handleSelectCustom}
            />

            <Box sx={{ display: 'flex', flexGrow: 1, minHeight: 0 }}>
                {/* Left: tabs (Fields / Layout) — same FieldsPalette and
                    LayoutPaletteItems as the FormDesigner. The Layout tab
                    is only available when the surrounding `<LayoutDesigner>`
                    is editable (custom layout mode); referenced templates
                    are read-only at the structural level. */}
                <Box
                    sx={{
                        width: 240, minWidth: 240,
                        borderRight: 1, borderColor: 'divider',
                        display: 'flex', flexDirection: 'column',
                        bgcolor: 'background.paper',
                    }}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    {/* Tabs always visible — locked layout shows an info
                        block in the Layout-tab content instead of an empty
                        palette, with a click-to-change-layout shortcut. */}
                    <Tabs value={tab} onChange={(_, v) => setTab(v)} variant="fullWidth">
                        <Tab value="fields" label="Fields" />
                        <Tab value="layout" label="Layout" />
                    </Tabs>
                    <Box sx={{ flexGrow: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
                        {tab === 'fields' && (
                            <FieldsPalette fields={subFields} bundle={bundle} embeddedItems={[]} mode={mode} />
                        )}
                        {tab === 'layout' && editable && (
                            <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                                <LayoutPaletteItems allowPageAreas={false} />
                            </Box>
                        )}
                        {tab === 'layout' && !editable && (
                            <Box sx={{ p: 2, overflow: 'auto' }}>
                                <Typography variant="body2" color="text.secondary">
                                    <T>Layout structure is locked while a template is selected.</T>
                                    {' '}
                                    <Link
                                        component="button"
                                        type="button"
                                        underline="hover"
                                        onClick={() => setChooserOpen(true)}
                                        sx={{ verticalAlign: 'baseline', cursor: 'pointer' }}
                                    >
                                        <T>Click here to change layout</T>
                                    </Link>
                                </Typography>
                            </Box>
                        )}
                    </Box>
                    {/* Delete drop zone — bottom of the left sidebar, same
                        placement as FormDesignerEditor. */}
                    <Box sx={{ p: 1, borderTop: 1, borderColor: 'divider' }}>
                        <DeleteDropZone />
                    </Box>
                </Box>

                {/* Center + right column wrapper */}
                <Box sx={{ display: 'flex', flexGrow: 1, minWidth: 0 }}>
                    <Box sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                            <LayoutDesignerCanvas />
                        </Box>
                    </Box>

                    {/* Right sidebar — selection-aware. Mirrors FormDesigner:
                        a layout-element selection wins over a field selection. */}
                    <Box
                        sx={{
                            width: 280, minWidth: 280,
                            borderLeft: 1, borderColor: 'divider',
                            overflow: 'auto', p: 1,
                            bgcolor: 'background.paper',
                        }}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        {selection.fieldHid && !selectedPath
                            ? <FieldEdit hid={selection.fieldHid} placementId={selection.placementId} />
                            : <LayoutDesignerSettings />}
                    </Box>
                </Box>
            </Box>
        </Box>
    );
}

// ── Sync: placer state → caller-provided slot-change callback ──────────

function DocumentLayoutSync({
    onSlotsChange,
}: {
    onSlotsChange: (slots: ILayoutSlotMapping[]) => void;
}) {
    const placer = useElementPlacer<PlacedField>();
    const lastRef = useRef<ILayoutSlotMapping[]>([]);

    const slots = useMemo<ILayoutSlotMapping[]>(() => {
        const out: ILayoutSlotMapping[] = [];
        for (const [slotId, ids] of Object.entries(placer.state.slotAssignments)) {
            for (const id of ids) {
                const el = placer.state.elements.find((e) => e.id === id);
                if (!el) continue;
                // Persist the per-placement overrides alongside the element so
                // field-design / label placement / visibility (and widget) aren't dropped on save.
                // Unset ones go as null, never omitted (see ILayoutSlotMapping):
                // the API keeps an omitted key's previous value per array index.
                out.push({
                    slotId,
                    element: el.element,
                    fieldDesign: el.fieldDesign ?? null,
                    labelPlacement: el.labelPlacement ?? null,
                    condition: el.condition ?? null,
                    widget: el.widget ?? null,
                });
            }
        }
        return out;
    }, [placer.state.slotAssignments, placer.state.elements]);

    useEffect(() => {
        if (isEqual(slots, lastRef.current)) return;
        lastRef.current = slots;
        onSlotsChange(slots);
    }, [slots, onSlotsChange]);

    return null;
}

// ── Helpers exposed for the modal toggle handler (legacy compat) ─────

/** Build the seed slot mapping placing every sub-field in the template's
 *  primary slot (`'main'` by default). Used by hosts that toggle layout-
 *  mode on for the first time. */
export function defaultSlotsForFields(fields: ISchema, slotId = 'main'): ILayoutSlotMapping[] {
    const out: ILayoutSlotMapping[] = [];
    for (const sub of Object.values(fields)) {
        if (!sub || typeof sub !== 'object' || !('_hid' in sub)) continue;
        out.push({ slotId, element: { field: { fieldReference: String((sub as IField)._hid) } } });
    }
    return out;
}

/** Default root used when seeding a layout from the One Column template. */
export const DOCUMENT_LAYOUT_FALLBACK_ROOT = FALLBACK_ROOT;
