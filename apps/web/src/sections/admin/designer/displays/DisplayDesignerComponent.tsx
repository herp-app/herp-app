import type { IDisplay, IEntity, IField, IFieldWidget, IValues, ILayout, ILayoutRegion, ISchema } from 'herp-types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Button, Chip, Typography } from '@mui/material';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { get } from 'lodash';
import { useSetAtom } from 'jotai';
import { ScopeProvider } from 'jotai-scope';
import { displayStateAtom } from '../../../../components/displays/DisplayContext';
import Section from '../../../../ui/section/Section';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SectionContent from '../../../../ui/section/SectionContent';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import T from '../../../../components/translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import {
    ElementPlacerProvider,
    ElementPlacerUi,
    useElementPlacerDispatch,
    useElementPlacerState,
    type ElementPlacerDndConfig,
} from '../element-placer';
import ElementPlacerLeftSidebar from '../element-placer/ElementPlacerLeftSidebar';
import ElementPlacerRightSidebar from '../element-placer/ElementPlacerRightSidebar';
import FieldDisplay from '../../../../components/fields/FieldDisplay';
import { TranslationProvider } from '../../../../components/translation/Translation';
import { FormLayoutFormInfoProvider } from '../../../../components/layout/LayoutFormInfoContext';
import { LayoutsStoreProvider } from '../forms/LayoutsStore';
import LayoutChooserModal from '../forms/LayoutChooserModal';
import useContentById from '../../../../utils/useContentById';
import DisplayFieldsPanel from './DisplayFieldsPanel';
import DisplayLayoutPanel from './DisplayLayoutPanel';
import DisplayElementEditPanel from './DisplayElementEditPanel';
import DisplayPreviewContentModal from './DisplayPreviewContentModal';
import { DisplayPreviewValuesContext, useDisplayPreviewValues } from './DisplayPreviewContext';
import type { IDisplayDesignerElement } from './types';

const ONE_COLUMN_HID = 'Layout.70866b7a6a08f4edbfecbce8';
const ONE_COLUMN_LABEL = 'One Column';
const ONE_COLUMN_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

/** Pending edits to fields' `defaultDisplayWidget`, keyed by field _hid. `null` = remove default. */
export type FieldDefaultWidgetEdits = Record<string, IFieldWidget | null>;

export interface DisplayDesignerComponentProps {
    initialValues?: IDisplay;
    entity: IEntity;
    bundle: string;
    /** Available layouts (templates + customs). Used for the layout chooser dialog. */
    layouts: ILayout[];
    onSubmit: (next: IDisplay, fieldDefaultWidgetEdits: FieldDefaultWidgetEdits) => void;
    onCancel?: () => void;
}

interface ParsedDisplay {
    root: ILayoutRegion;
    slotAssignments: Record<string, string[]>;
    elements: IDisplayDesignerElement[];
    /** Layout HID + label when the display references a TEMPLATE layout. Undefined → custom mode. */
    templateLayoutHid?: string;
    templateLayoutLabel?: string;
    /** _hid of the existing custom layout (if any) — used so PUT updates instead of POSTing a new layout. */
    customLayoutHid?: string;
    layoutName?: string;
    layoutLabel?: string;
}

/** Parses an `IDisplay` into the initial state needed by `ElementPlacerProvider` — root region,
 *  slot assignments, placed elements, and template/custom layout info. Step 1 only handles the
 *  main (top-level) layout — no document/block sub-layouts. */
function parseDisplay(display: IDisplay | undefined, entity: IEntity): ParsedDisplay {
    if (!display?.layouts || display.layouts.length === 0) {
        // Brand-new display: default to the One Column template
        return {
            root: ONE_COLUMN_ROOT,
            slotAssignments: {},
            elements: [],
            templateLayoutHid: ONE_COLUMN_HID,
            templateLayoutLabel: ONE_COLUMN_LABEL,
        };
    }

    const main = display.layouts.find(l => l.for === undefined) ?? display.layouts[0];
    const rawLayout = main.layout as
        | { _hid?: { toString(): string }; root?: ILayoutRegion; template?: boolean; label?: string; name?: string }
        | string
        | undefined;

    let root = ONE_COLUMN_ROOT;
    let templateLayoutHid: string | undefined;
    let templateLayoutLabel: string | undefined;
    let customLayoutHid: string | undefined;
    let layoutName: string | undefined;
    let layoutLabel: string | undefined;

    if (typeof rawLayout === 'string') {
        // Pure HID reference (presumably a template). Without the populated object we can't be 100%
        // sure it's a template, but treat as one — DataLoader normally returns the populated layout.
        templateLayoutHid = rawLayout;
    } else if (rawLayout && typeof rawLayout === 'object') {
        root = rawLayout.root ?? ONE_COLUMN_ROOT;
        layoutName = rawLayout.name;
        layoutLabel = rawLayout.label;
        if (rawLayout.template && rawLayout._hid) {
            templateLayoutHid = rawLayout._hid.toString();
            templateLayoutLabel = rawLayout.label;
        } else if (rawLayout._hid) {
            customLayoutHid = rawLayout._hid.toString();
        }
    }

    // Resolve schema key by field _hid — runtime renders look up content values by SCHEMA KEY,
    // not by `field.name`, so we keep them in sync to avoid empty previews when they differ.
    const byHid = new Map<string, { key: string; field: IField }>();
    const fieldsObj = entity.fields as Record<string, IField> | undefined;
    if (fieldsObj && typeof fieldsObj === 'object') {
        for (const key of Object.keys(fieldsObj)) {
            const f = fieldsObj[key];
            if (f && typeof f === 'object' && '_hid' in f) byHid.set(f._hid.toString(), { key, field: f });
        }
    }

    const slotAssignments: Record<string, string[]> = {};
    const elements: IDisplayDesignerElement[] = [];

    for (const slotMapping of main.slots ?? []) {
        const elementHid = typeof slotMapping.element === 'string'
            ? slotMapping.element
            : (slotMapping.element as { _hid?: { toString(): string } } | undefined)?._hid?.toString() ?? '';
        const found = byHid.get(elementHid);
        if (!found) continue;

        const fieldId = found.key;
        if (!slotAssignments[slotMapping.slotId]) slotAssignments[slotMapping.slotId] = [];
        slotAssignments[slotMapping.slotId].push(fieldId);

        if (!elements.find(e => e.id === fieldId)) {
            const widget = (slotMapping as { widget?: unknown }).widget;
            elements.push({
                id: fieldId,
                fieldHid: elementHid,
                field: found.field,
                widget: widget && typeof widget === 'object' ? widget as IDisplayDesignerElement['widget'] : undefined,
            });
        }
    }

    return {
        root,
        slotAssignments,
        elements,
        templateLayoutHid,
        templateLayoutLabel,
        customLayoutHid,
        layoutName,
        layoutLabel,
    };
}

/** Reusable Display Designer. Owns the designer experience for a single display but does NOT
 *  touch the network — `onSubmit` is called with the new `IDisplay` shape; the caller persists.
 *  Future: ViewDesigner can reuse this for embedded display editing. */
export default function DisplayDesignerComponent(props: DisplayDesignerComponentProps) {
    const { data: schemaResponse } = useConfiguration<{ schema: ISchema }>('/layouts/schema');

    const initial = useMemo(() => parseDisplay(props.initialValues, props.entity), [props.initialValues, props.entity]);

    if (!schemaResponse?.schema) {
        return <LoadingConfiguration />;
    }

    const layoutMeta = {
        name: initial.layoutName ?? props.initialValues?.name ?? 'displayLayout',
        label: initial.layoutLabel ?? `${props.initialValues?.label ?? 'Display'} Layout`,
        bundle: props.bundle,
        _hid: initial.customLayoutHid,
    };

    return (
        <LayoutsStoreProvider layouts={props.layouts}>
            <ElementPlacerProvider
                root={initial.root}
                layoutMeta={layoutMeta}
                elements={initial.elements}
                slotAssignments={initial.slotAssignments}
                layoutSchema={schemaResponse.schema}
                templateLayoutHid={initial.templateLayoutHid}
                templateLayoutLabel={initial.templateLayoutLabel}
            >
                <FormLayoutFormInfoProvider>
                    <DisplayDesignerInner {...props} />
                </FormLayoutFormInfoProvider>
            </ElementPlacerProvider>
        </LayoutsStoreProvider>
    );
}

function DisplayDesignerInner({ initialValues, entity, bundle, onSubmit }: DisplayDesignerComponentProps) {
    const dispatch = useElementPlacerDispatch();
    const state = useElementPlacerState();
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);
    const [previewChooserOpen, setPreviewChooserOpen] = useState(false);
    const [previewContentId, setPreviewContentId] = useState<string | undefined>(undefined);
    // 'none' = render field-info placeholders on the canvas (so designers see something even
    // without picked content). 'preview' = render the real display widgets with live data.
    const [previewMode, setPreviewMode] = useState<'none' | 'preview'>('none');
    // Pending field-level default widget changes — accumulated in the left sidebar dialog and
    // applied to the entity fields on save (POST/PUT /fieldWidgets, then PUT /fields/:hid).
    const [fieldDefaultWidgetEdits, setFieldDefaultWidgetEdits] = useState<FieldDefaultWidgetEdits>({});
    const handleEditFieldDefaultWidget = useCallback((fieldHid: string, widget: IFieldWidget | null) => {
        setFieldDefaultWidgetEdits(prev => ({ ...prev, [fieldHid]: widget }));
    }, []);

    const isTemplateMode = !!state.templateLayoutHid;

    // Loaded preview content values; passed via context to canvas FieldPreviews so widgets render real data.
    const { data: previewContent } = useContentById<IValues>(previewContentId);

    const dndConfig: ElementPlacerDndConfig<IDisplayDesignerElement> = useMemo(() => ({
        onElementDrop: (data, slotId, index) => {
            const elem = data.element as IDisplayDesignerElement | undefined;
            if (!elem) return;
            dispatch({ type: 'PLACED_SET', element: elem });
            dispatch({ type: 'SLOT_ASSIGN', slotId, elementId: elem.id, index });
        },
    }), [dispatch]);

    const handleSave = useCallback(() => {
        const next: IDisplay = buildDisplay({
            initialValues,
            entity,
            bundle,
            root: state.root,
            slotAssignments: state.slotAssignments,
            elements: state.elements as IDisplayDesignerElement[],
            templateLayoutHid: state.templateLayoutHid,
            customLayoutHid: state.layoutMeta._hid,
            layoutName: state.layoutMeta.name,
            layoutLabel: state.layoutMeta.label,
        });
        onSubmit(next, fieldDefaultWidgetEdits);
    }, [state, initialValues, entity, bundle, onSubmit, fieldDefaultWidgetEdits]);

    const previewContentLabel = previewContent
        ? (previewContent.label || previewContent.title || previewContent.name || previewContentId) as string
        : undefined;
    // Only flow values into the canvas when preview is actually active. In 'none' mode the
    // canvas falls back to rendering field-info placeholders (see FieldPreview).
    const effectivePreviewValues = previewMode === 'preview' ? previewContent : undefined;

    const handlePreviewClick = () => {
        if (previewMode === 'preview') {
            // Already previewing — let the user pick a different content.
            setPreviewChooserOpen(true);
        } else if (!previewContentId) {
            // First time enabling preview without a content yet — pick one.
            setPreviewChooserOpen(true);
        } else {
            // Content was already picked, just turn previewing back on.
            setPreviewMode('preview');
        }
    };

    const handlePreviewSelect = (id: string | undefined) => {
        setPreviewContentId(id);
        setPreviewMode(id ? 'preview' : 'none');
    };

    return (
        <Section>
            <SectionHeader
                title={initialValues?.label ?? 'New Display'}
                subtitle={initialValues?.description}
                actions={<Button onClick={handleSave}><T>Save</T></Button>}
            />
            <SectionContent>
                <DisplayPreviewValuesContext.Provider value={effectivePreviewValues}>
                <ScopeProvider atoms={[displayStateAtom]}>
                <DisplayStateSync entity={entity} values={effectivePreviewValues} />
                    <ElementPlacerUi<IDisplayDesignerElement>
                        renderLeftSidebar={() => (
                            <ElementPlacerLeftSidebar
                                title="Display Designer"
                                elementsTabLabel="Fields"
                                layoutTabLabel="Layout"
                                renderElementsTab={() => <DisplayFieldsPanel entity={entity} />}
                                renderLayoutTab={() => <DisplayLayoutPanel onOpenLayoutChooser={() => setLayoutChooserOpen(true)} />}
                            />
                        )}
                        renderRightSidebar={() => (
                            <ElementPlacerRightSidebar
                                renderElementEditor={() => (
                                    <DisplayElementEditPanel
                                        fieldDefaultWidgetEdits={fieldDefaultWidgetEdits}
                                        onEditFieldDefaultWidget={handleEditFieldDefaultWidget}
                                    />
                                )}
                                emptyText="Drop a field on the canvas, then click it to choose its display widget."
                            />
                        )}
                        renderElementPreview={(elem) => <FieldPreview element={elem} />}
                        dndConfig={dndConfig}
                        emptySlotLabel="Drop a field here"
                        header={
                            <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, px: 1, py: 0.5 }}>
                                <Box sx={{ display: 'flex' }}>
                                    <Chip
                                        label="No Preview"
                                        size="small"
                                        color={previewMode === 'none' ? 'primary' : 'default'}
                                        variant="outlined"
                                        onClick={() => setPreviewMode('none')}
                                        sx={{
                                            cursor: 'pointer',
                                            borderTopRightRadius: 0,
                                            borderBottomRightRadius: 0,
                                            borderRight: 'none',
                                        }}
                                    />
                                    <Chip
                                        icon={<VisibilityIcon />}
                                        label={previewContentLabel ? `Preview: ${previewContentLabel}` : 'Preview Content'}
                                        size="small"
                                        color={previewMode === 'preview' ? 'primary' : 'default'}
                                        variant="outlined"
                                        onClick={handlePreviewClick}
                                        sx={{
                                            cursor: 'pointer',
                                            borderTopLeftRadius: 0,
                                            borderBottomLeftRadius: 0,
                                        }}
                                    />
                                </Box>
                                <Chip
                                    icon={<ViewQuiltIcon />}
                                    label={isTemplateMode ? (state.templateLayoutLabel || 'Template') : 'Custom Layout'}
                                    size="small"
                                    color={isTemplateMode ? 'primary' : 'default'}
                                    variant="outlined"
                                    onClick={() => setLayoutChooserOpen(true)}
                                    sx={{ cursor: 'pointer' }}
                                />
                            </Box>
                        }
                    />
                </ScopeProvider>
                </DisplayPreviewValuesContext.Provider>
            </SectionContent>
            <DisplayPreviewContentModal
                open={previewChooserOpen}
                entity={entity}
                currentContentId={previewContentId}
                onClose={() => setPreviewChooserOpen(false)}
                onSelect={handlePreviewSelect}
            />
            <LayoutChooserModal
                open={layoutChooserOpen}
                onClose={() => setLayoutChooserOpen(false)}
                currentTemplateHid={state.templateLayoutHid}
                onSelectTemplate={(template) => {
                    dispatch({
                        type: 'SET_LAYOUT_TEMPLATE',
                        templateLayoutHid: template._hid.toString(),
                        root: template.root,
                        label: template.label,
                    });
                }}
                onSelectCustom={() => {
                    dispatch({ type: 'CLEAR_LAYOUT_TEMPLATE' });
                }}
            />
        </Section>
    );
}

/** Canvas preview for a placed entity field. Two render modes:
 *  - **Preview ON** (`previewValues` from `DisplayPreviewValuesContext` is defined): renders the
 *    real `<FieldDisplay>` with the per-placement widget override (or the field's
 *    `defaultDisplayWidget`) and the live value from the picked content.
 *  - **Preview OFF** (no `previewValues`): renders a compact field-info placeholder (label · name
 *    + fieldType chip) so designers always see something on the canvas, even without picking a
 *    content first. */
function FieldPreview({ element }: { element: IDisplayDesignerElement }) {
    const dispatch = useElementPlacerDispatch();
    const { editElementId } = useElementPlacerState();
    const previewValues = useDisplayPreviewValues();
    const { field, widget } = element;
    const isSelected = editElementId === element.id;
    const previewActive = !!previewValues;

    const handleClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        dispatch({ type: 'EDIT_ELEMENT', id: element.id });
    };

    const widgetForRender = widget ?? (field.defaultDisplayWidget && typeof field.defaultDisplayWidget === 'object'
        ? field.defaultDisplayWidget
        : undefined);

    // `element.id` is the schema key — same path the runtime renderer uses for value lookup.
    const value = previewValues ? get(previewValues, element.id) : undefined;

    return (
        <TranslationProvider enabled={false}>
            <Box
                onClick={handleClick}
                sx={{
                    p: 1,
                    borderRadius: 1,
                    cursor: 'pointer',
                    bgcolor: isSelected ? 'action.selected' : 'transparent',
                    '&:hover': { bgcolor: isSelected ? 'action.selected' : 'action.hover' },
                }}
            >
                {previewActive ? (
                    <FieldDisplay
                        field={field}
                        widget={widgetForRender as any}
                        value={value}
                        display={{ _hid: '' } as any}
                    />
                ) : (
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                            {field.label ?? field.name} <Box component="span" sx={{ color: 'text.disabled' }}>· {field.name}</Box>
                        </Typography>
                        <Chip size="small" label={field.fieldType} sx={{ height: 18, fontSize: 10 }} />
                    </Box>
                )}
            </Box>
        </TranslationProvider>
    );
}

/** Initializes/updates the scoped `displayStateAtom` so display widgets that read from it
 *  (e.g. `FieldBlockContent` for nested block fields) work inside the designer canvas without
 *  needing the full runtime `DisplayProvider`.
 *
 *  Mirrors `DisplayProviderInner`'s pattern: seed once SYNCHRONOUSLY during the first render
 *  (via ref guard) so children rendered after this component see the populated atom on their
 *  first render, then re-sync on prop changes via `useEffect`. */
function DisplayStateSync({ entity, values }: { entity: IEntity; values?: IValues }) {
    const setState = useSetAtom(displayStateAtom);
    const initialized = useRef(false);

    if (!initialized.current) {
        initialized.current = true;
        setState({
            schema: entity.fields as ISchema,
            values: values ?? ({} as IValues),
            layouts: undefined,
        });
    }

    useEffect(() => {
        setState({
            schema: entity.fields as ISchema,
            values: values ?? ({} as IValues),
            layouts: undefined,
        });
    }, [entity.fields, values, setState]);

    return null;
}

interface BuildDisplayArgs {
    initialValues: IDisplay | undefined;
    entity: IEntity;
    bundle: string;
    root: ILayoutRegion;
    slotAssignments: Record<string, string[]>;
    elements: IDisplayDesignerElement[];
    /** Set when in template mode — the layout reference that gets saved as a string HID. */
    templateLayoutHid?: string;
    /** _hid of an existing custom layout that should be PUT-updated. Undefined for a new custom. */
    customLayoutHid?: string;
    layoutName?: string;
    layoutLabel?: string;
}

/** Produces an `IDisplay` save payload. In TEMPLATE mode `layouts[0].layout` is the template HID
 *  string — the API stores the reference as-is, no layout document is created. In CUSTOM mode
 *  `layouts[0].layout` is an inline layout object that the save hook will POST/PUT to `/layouts`
 *  before sending the display itself. */
function buildDisplay(args: BuildDisplayArgs): IDisplay {
    const {
        initialValues, entity, bundle, root, slotAssignments, elements,
        templateLayoutHid, customLayoutHid, layoutName, layoutLabel,
    } = args;

    const slots = Object.entries(slotAssignments).flatMap(([slotId, ids]) =>
        ids.map(id => {
            const elem = elements.find(e => e.id === id);
            const base = { slotId, element: elem ? elem.fieldHid : id };
            return elem?.widget ? { ...base, widget: elem.widget } : base;
        }),
    );

    type LayoutField = NonNullable<IDisplay['layouts']>[number]['layout'];
    type SlotField = NonNullable<IDisplay['layouts']>[number]['slots'];

    const layoutValue: LayoutField = templateLayoutHid
        ? (templateLayoutHid as unknown as LayoutField)
        : ({
            ...(customLayoutHid ? { _hid: customLayoutHid } : {}),
            type: 'layout' as const,
            name: layoutName ?? initialValues?.name ?? 'displayLayout',
            label: layoutLabel ?? `${initialValues?.label ?? 'Display'} Layout`,
            bundle,
            root,
        } as unknown as LayoutField);

    const entityHid = (initialValues?.entity?._hid ?? entity._hid).toString();

    const next: IDisplay = {
        _hid: initialValues?._hid ?? ('' as IDisplay['_hid']),
        type: 'display',
        bundle: initialValues?.bundle ?? bundle,
        name: initialValues?.name ?? '',
        label: initialValues?.label ?? '',
        description: initialValues?.description,
        entity: entityHid as unknown as IDisplay['entity'],
        layouts: [{
            layout: layoutValue,
            slots: slots as SlotField,
        }],
    } as IDisplay;

    return next;
}
