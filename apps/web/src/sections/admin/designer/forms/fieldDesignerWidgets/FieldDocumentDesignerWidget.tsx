import type { IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import type { IField, IFieldDocument, ILayout, ILayoutRegion } from 'herp-types';
import { useState, useEffect } from 'react';
import { getUntrackedObject } from 'react-tracked';
import { Box, Card, CardContent, Chip, FormHelperText, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import ViewStreamIcon from '@mui/icons-material/ViewStream';
import WidgetsIcon from '@mui/icons-material/Widgets';
import EditNoteIcon from '@mui/icons-material/EditNote';
import { camelCase } from 'lodash';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useFormDesignerState, useFormDesignerDispatch } from '../FormDesignerContext';
import { CanvasSlotContext } from '../../layouts/LayoutDesignerCanvas';
import LayoutDesignerCanvas from '../../layouts/LayoutDesignerCanvas';
import { useSlotRenderer } from '../FormDesignerCanvas';
import SubLayoutContextBridge from './SubLayoutContextBridge';
import LayoutChooserModal from '../LayoutChooserModal';
import { useLayoutsStore } from '../LayoutsStore';
import { buildWidgetValue } from '../WidgetChooser';

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldDocument>;
};

// Default to one_column template layout
const ONE_COLUMN_HID = 'Layout.70866b7a6a08f4edbfecbce8';
const ONE_COLUMN_LABEL = 'One Column';
const ONE_COLUMN_ROOT: ILayoutRegion = {
    id: 'root',
    layout: 'stack',
    gap: 'md',
    elements: [{ slot: { id: 'main' } }],
};

type LayoutMode = 'stack' | 'widget' | 'form-override';

export default function FieldDocumentDesignerWidget({ element: trackedElement }: Props) {
    // Unwrap react-tracked proxy — frozen immer objects cause proxy invariant
    // violations when react-tracked tries to return tracked sub-properties.
    // The parent component already tracks the elements array, so re-renders propagate via props.
    const element = (getUntrackedObject(trackedElement) ?? trackedElement) as typeof trackedElement;
    const field = element.configuration;
    const fieldHid = field._hid.toString();
    const { subLayouts, subSlotAssignments, elements, widgets } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);

    const { getByHid } = useLayoutsStore();
    const subLayout = subLayouts[fieldHid];
    const layoutMode: LayoutMode = subLayout?.layoutMode ?? 'stack';

    // Ensure sub-layout exists — detect existing widget layout config or default to stack
    useEffect(() => {
        if (subLayout) return;

        const docFields = field.fields;

        // Helper: ensure all document sub-fields exist as child elements
        const ensureSubFieldElements = () => {
            if (!docFields || typeof docFields !== 'object') return;
            for (const [_name, subField] of Object.entries(docFields)) {
                if (!subField || typeof subField !== 'object' || !('_hid' in subField)) continue;
                const sf = subField as IField;
                if (!elements.find(e => e.id === sf.name)) {
                    dispatch({ type: 'FIELD_SET', field: { id: sf.name, configuration: sf, parent: fieldHid } });
                }
            }
        };

        // Check if field already has a widget with layout configuration
        const existingWidget = field.defaultInputWidget;
        const wConfig = typeof existingWidget === 'object' ? existingWidget?.configuration as Record<string, any> : undefined;
        const wLayout = wConfig?.layout as { layout?: unknown; slots?: Array<{ slotId: string; element: unknown }> } | undefined;
        if (wLayout?.layout && wLayout?.slots) {
            const layoutRef = wLayout.layout;
            const layoutHid = typeof layoutRef === 'string' ? layoutRef
                : (typeof layoutRef === 'object' && layoutRef !== null && '_hid' in (layoutRef as any)) ? (layoutRef as any)._hid?.toString()
                : undefined;
            const fullLayout = layoutHid ? getByHid(layoutHid) : undefined;
            const resolvedRoot = fullLayout?.root ?? ONE_COLUMN_ROOT;

            ensureSubFieldElements();

            dispatch({
                type: 'SUB_LAYOUT_SET',
                fieldHid,
                root: resolvedRoot,
                meta: {
                    name: camelCase(`layout${capitalizeFirstLetter(field.name)}`),
                    label: `Layout for ${field.label}`,
                },
                ...(layoutHid ? {
                    templateLayoutHid: layoutHid,
                    templateLayoutLabel: fullLayout?.label,
                } : {}),
                layoutMode: 'widget',
            });

            // Assign fields to slots from widget config
            for (const slot of wLayout.slots) {
                const elementHid = typeof slot.element === 'string'
                    ? slot.element
                    : (slot.element as any)?._hid?.toString() ?? '';
                // Find by HID or by element name (sub-fields use name as id)
                const subElem = elements.find(e => e.configuration._hid.toString() === elementHid)
                    ?? (docFields ? Object.values(docFields).find(sf =>
                        sf && typeof sf === 'object' && '_hid' in sf && (sf as IField)._hid.toString() === elementHid
                    ) as IField | undefined : undefined);
                if (subElem) {
                    const fieldId = 'id' in subElem ? (subElem as any).id : (subElem as IField).name;
                    dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId: slot.slotId, fieldId });
                }
            }
            return;
        }

        // Default: stack mode with one-column layout, all sub-fields in main slot
        ensureSubFieldElements();

        dispatch({
            type: 'SUB_LAYOUT_SET',
            fieldHid,
            root: ONE_COLUMN_ROOT,
            meta: {
                name: camelCase(`layout${capitalizeFirstLetter(field.name)}`),
                label: `Layout for ${field.label}`,
            },
            templateLayoutHid: ONE_COLUMN_HID,
            templateLayoutLabel: ONE_COLUMN_LABEL,
            layoutMode: 'stack',
        });

        // Assign all sub-fields to the main slot
        if (docFields && typeof docFields === 'object') {
            for (const [_name, subField] of Object.entries(docFields)) {
                if (!subField || typeof subField !== 'object' || !('_hid' in subField)) continue;
                dispatch({ type: 'SUB_SLOT_ASSIGN', fieldHid, slotId: 'main', fieldId: (subField as IField).name });
            }
        }
    }, [fieldHid]); // eslint-disable-line react-hooks/exhaustive-deps

    const subSlots = subSlotAssignments[fieldHid] ?? {};
    const subElements = elements.filter(e => e.parent === fieldHid);

    const widget = field.defaultInputWidget;

    const handleModeChange = (_: unknown, newMode: LayoutMode | null) => {
        if (!newMode || newMode === layoutMode) return;

        // When switching to 'widget' mode, ensure an input widget exists to store the layout
        if (newMode === 'widget') {
            const widgetKey = `${element.id}:input`;
            if (!widgets[widgetKey]) {
                const widgetValue = buildWidgetValue({
                    existingHid: typeof widget === 'object' ? widget?._hid?.toString() ?? '' : '',
                    fieldName: field.name,
                    fieldBundle: field.bundle,
                    widgetTypeName: 'documentDefault',
                    widgetTypeLabel: 'Document Default Input',
                    widgetTypeHid: 'FieldWidgetType.6274fde3a131b5453395861c',
                    configuration: typeof widget === 'object' ? widget?.configuration : undefined,
                });
                dispatch({ type: 'WIDGET_SET', key: widgetKey, widget: widgetValue as any });
                dispatch({
                    type: 'FIELD_CONFIG_UPDATE',
                    id: element.id,
                    configuration: { defaultInputWidget: widgetValue },
                });
            }
        }

        dispatch({ type: 'SUB_LAYOUT_SET_MODE', fieldHid, layoutMode: newMode });
    };

    const handleSelectTemplate = (template: ILayout) => {
        dispatch({
            type: 'SET_SUB_LAYOUT_TEMPLATE',
            fieldHid,
            templateLayoutHid: template._hid.toString(),
            root: template.root,
            label: template.label,
        });
    };

    const handleSelectCustom = () => {
        dispatch({ type: 'CLEAR_SUB_LAYOUT_TEMPLATE', fieldHid });
    };

    const showLayoutChooser = layoutMode === 'widget' || layoutMode === 'form-override';

    return (
        <Card>
            <CardContent>
                {!widget?.configuration?.hideLabel && <Typography>{field.label}</Typography>}
                {field.description && <FormHelperText sx={{ ml: 0 }}>{field.description}</FormHelperText>}

                {/* Layout mode selector */}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', my: 0.5 }}>
                    <ToggleButtonGroup
                        value={layoutMode}
                        exclusive
                        onChange={handleModeChange}
                        size="small"
                        sx={{ '& .MuiToggleButton-root': { py: 0.25, px: 1, textTransform: 'none', fontSize: '0.75rem' } }}
                    >
                        <ToggleButton value="stack">
                            <ViewStreamIcon sx={{ fontSize: 14, mr: 0.5 }} />
                            Stacked
                        </ToggleButton>
                        <ToggleButton value="widget">
                            <WidgetsIcon sx={{ fontSize: 14, mr: 0.5 }} />
                            Set a Layout
                        </ToggleButton>
                        <ToggleButton value="form-override">
                            <EditNoteIcon sx={{ fontSize: 14, mr: 0.5 }} />
                            Override only for this form
                        </ToggleButton>
                    </ToggleButtonGroup>
                    {showLayoutChooser && (
                        <Chip
                            icon={<ViewQuiltIcon />}
                            label={subLayout?.templateLayoutHid ? (subLayout?.templateLayoutLabel || 'Template') : 'Custom Layout'}
                            size="small"
                            color={subLayout?.templateLayoutHid ? 'primary' : 'default'}
                            variant="outlined"
                            onClick={() => setLayoutChooserOpen(true)}
                            sx={{ cursor: 'pointer' }}
                        />
                    )}
                </Box>

                <SubLayoutContextBridge fieldHid={fieldHid}>
                    <SubLayoutCanvasWithSlots subSlots={subSlots} subElements={subElements} />
                </SubLayoutContextBridge>
                {showLayoutChooser && (
                    <LayoutChooserModal
                        open={layoutChooserOpen}
                        onClose={() => setLayoutChooserOpen(false)}
                        currentTemplateHid={subLayout?.templateLayoutHid}
                        onSelectTemplate={handleSelectTemplate}
                        onSelectCustom={handleSelectCustom}
                    />
                )}
            </CardContent>
        </Card>
    );
}

function SubLayoutCanvasWithSlots({ subSlots, subElements }: {
    subSlots: Record<string, string[]>;
    subElements: IFormDesignerFieldConfiguration[];
}) {
    const renderSlot = useSlotRenderer(subSlots, subElements);

    return (
        <CanvasSlotContext.Provider value={renderSlot}>
            <LayoutDesignerCanvas />
        </CanvasSlotContext.Provider>
    );
}
