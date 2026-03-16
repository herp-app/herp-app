import type { IFormDesignerFieldConfiguration } from '../FormDesigner2Context';
import type { IFieldDocument, ILayout2, ILayout2Region } from 'herp-types';
import { useState, useEffect } from 'react';
import { Box, Card, CardContent, Chip, FormHelperText, Typography } from '@mui/material';
import ViewQuiltIcon from '@mui/icons-material/ViewQuilt';
import { camelCase } from 'lodash';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useFormDesigner2State, useFormDesigner2Dispatch } from '../FormDesigner2Context';
import { CanvasSlotContext } from '../../layouts2/LayoutDesigner2Canvas';
import LayoutDesigner2Canvas from '../../layouts2/LayoutDesigner2Canvas';
import { useSlotRenderer } from '../FormDesigner2Canvas';
import SubLayoutContextBridge from './SubLayoutContextBridge';
import LayoutChooserModal from '../LayoutChooserModal';

type Props = {
    element: IFormDesignerFieldConfiguration<IFieldDocument>;
};

const EMPTY_SUB_ROOT: ILayout2Region = {
    id: 'root',
    layout: 'stack',
    gap: 'sm',
    elements: [],
};

export default function FieldDocumentDesignerWidget2({ element }: Props) {
    const field = element.configuration;
    const fieldHid = field._hid.toString();
    const { subLayouts, subSlotAssignments, elements } = useFormDesigner2State();
    const dispatch = useFormDesigner2Dispatch();
    const [layoutChooserOpen, setLayoutChooserOpen] = useState(false);

    const subLayout = subLayouts[fieldHid];

    // Ensure sub-layout exists
    useEffect(() => {
        if (!subLayout) {
            dispatch({
                type: 'SUB_LAYOUT_SET',
                fieldHid,
                root: EMPTY_SUB_ROOT,
                meta: {
                    name: camelCase(`layout${capitalizeFirstLetter(field.name)}`),
                    label: `Layout for ${field.label}`,
                },
            });
        }
    }, [fieldHid]);

    const subSlots = subSlotAssignments[fieldHid] ?? {};
    const subElements = elements.filter(e => e.parent === fieldHid);
    const isTemplateMode = !!subLayout?.templateLayoutHid;

    const widget = field.defaultInputWidget;

    const handleSelectTemplate = (template: ILayout2) => {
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
            <LayoutDesigner2Canvas />
        </CanvasSlotContext.Provider>
    );
}
