import type { IFormDesignerFieldConfiguration } from '../FormDesigner2Context';
import type { IFieldDocument, ILayout2Region } from 'herp-types';
import { Card, CardContent, FormHelperText, Typography } from '@mui/material';
import { camelCase } from 'lodash';
import { useCallback, useMemo } from 'react';
import { capitalizeFirstLetter } from '../../../../../utils/helper';
import { useFormDesigner2State, useFormDesigner2Dispatch } from '../FormDesigner2Context';
import SubLayoutCanvas from './SubLayoutCanvas';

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

    // Get or create sub-layout for this document field
    const subLayout = subLayouts[fieldHid];
    const subRoot = subLayout?.root ?? EMPTY_SUB_ROOT;

    // Ensure sub-layout exists on first render
    useMemo(() => {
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

    const widget = field.defaultInputWidget;

    return (
        <Card>
            <CardContent>
                {!widget?.configuration?.hideLabel && <Typography>{field.label}</Typography>}
                {field.description && <FormHelperText sx={{ ml: 0 }}>{field.description}</FormHelperText>}
                <SubLayoutCanvas
                    fieldHid={fieldHid}
                    root={subRoot}
                    slotAssignments={subSlots}
                    elements={subElements}
                />
            </CardContent>
        </Card>
    );
}
