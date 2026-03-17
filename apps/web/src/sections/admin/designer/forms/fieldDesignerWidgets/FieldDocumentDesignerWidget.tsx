import type { IFormDesignerFieldConfiguration } from '../FormDesignerContext';
import type { IFieldDocument, ILayout, ILayoutRegion } from 'herp-types';
import { useState, useEffect } from 'react';
import { Box, Card, CardContent, Chip, FormHelperText, Typography } from '@mui/material';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { camelCase } from 'lodash';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useFormDesignerState, useFormDesignerDispatch } from '../FormDesignerContext';
import { CanvasSlotContext } from '../../layouts/LayoutDesignerCanvas';
import LayoutDesignerCanvas from '../../layouts/LayoutDesignerCanvas';
import { useSlotRenderer } from '../FormDesignerCanvas';
import SubLayoutContextBridge from './SubLayoutContextBridge';
import LayoutChooserModal from '../LayoutChooserModal';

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

export default function FieldDocumentDesignerWidget({ element }: Props) {
    const field = element.configuration;
    const fieldHid = field._hid.toString();
    const { subLayouts, subSlotAssignments, elements } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);

    const subLayout = subLayouts[fieldHid];

    // Ensure sub-layout exists — default to one_column template
    useEffect(() => {
        if (!subLayout) {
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
            });
        }
    }, [fieldHid]);

    const subSlots = subSlotAssignments[fieldHid] ?? {};
    const subElements = elements.filter(e => e.parent === fieldHid);
    const isTemplateMode = !!subLayout?.templateLayoutHid;

    const widget = field.defaultInputWidget;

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

    return (
        <Card>
            <CardContent>
                {!widget?.configuration?.hideLabel && <Typography>{field.label}</Typography>}
                {field.description && <FormHelperText sx={{ ml: 0 }}>{field.description}</FormHelperText>}
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', my: 0.5 }}>
                    <Chip
                        icon={<ViewQuiltIcon />}
                        label={isTemplateMode ? (subLayout?.templateLayoutLabel || 'Template') : 'Custom Layout'}
                        size="small"
                        color={isTemplateMode ? 'primary' : 'default'}
                        variant="outlined"
                        onClick={() => setLayoutChooserOpen(true)}
                        sx={{ cursor: 'pointer' }}
                    />
                </Box>
                <SubLayoutContextBridge fieldHid={fieldHid}>
                    <SubLayoutCanvasWithSlots subSlots={subSlots} subElements={subElements} />
                </SubLayoutContextBridge>
                <LayoutChooserModal
                    open={layoutChooserOpen}
                    onClose={() => setLayoutChooserOpen(false)}
                    currentTemplateHid={subLayout?.templateLayoutHid}
                    onSelectTemplate={handleSelectTemplate}
                    onSelectCustom={handleSelectCustom}
                />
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
