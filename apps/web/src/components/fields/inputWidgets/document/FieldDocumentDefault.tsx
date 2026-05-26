import type { IFieldDocument, IFieldsInputWidgetProps, IFieldWidget, ILayout, ILayoutSlotMapping, ISchema, IValues, LayoutField } from 'herp-types';
import { InputAdornment, Typography, Card, CardContent, Box, FormHelperText, styled } from '@mui/material';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import T from '../../../translation/Translation';
import React, { useMemo } from 'react';
import HtmlComment from '../../../../utils/HtmlComment';
import useConfiguration from '../../../../utils/useConfiguration';
import { useResolvedLayout } from '../../../../sections/admin/designer/_shared/field/useResolved';

const DocumentWrapperCard = styled(Card)(({theme}) => ({
    mb: 4,
    backgroundColor: "inherit"
}));

interface IFieldDocumentDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    disableCard?: boolean;
    layout?: {
        layout: string;
        slots: Array<ILayoutSlotMapping>;
    };
}

type Props = IFieldsInputWidgetProps<{[key: string]: unknown}, IFieldDocument, IFieldWidget<IFieldDocumentDefaultConfiguration>>;


export default function FieldDocumentDefault (props: Props) {
    const { field, path, overrides, widget } = props;

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    // Default Card Wrapper
    let Wrapper = WrapperCard;

    if (widget?.configuration?.disableCard) {
        Wrapper = WrapperBox;
    }

    // Resolve the layout reference — may be a string HID or an already-populated object
    const wLayout = widget?.configuration?.layout;
    const layoutRef = wLayout?.layout;
    const layoutHid = typeof layoutRef === 'string' ? layoutRef
        : (typeof layoutRef === 'object' && layoutRef !== null && '_hid' in (layoutRef as any)) ? (layoutRef as any)._hid?.toString()
        : undefined;
    // First consult the designer's change-set / saved-snapshot for the
    // layout — newly forked custom layouts live there under a tempHid that
    // can't be fetched from the backend yet. Falls back to the API fetch
    // for real (saved) hids when no scoped entry exists.
    const scopedLayout = useResolvedLayout(layoutHid);
    const fetchNeeded = !!layoutHid && !scopedLayout && !layoutHid.startsWith('__tmp_');
    const { data: fetchedLayout } = useConfiguration<ILayout>(
        fetchNeeded ? `/layouts/${layoutHid}` : undefined,
    );

    // Build widget-level layout configuration (if any)
    const widgetLayout = useMemo((): LayoutField | undefined => {
        if (!wLayout?.slots) return undefined;
        const layoutObj = typeof layoutRef === 'object' && layoutRef !== null
            ? layoutRef as ILayout
            : scopedLayout ?? fetchedLayout ?? undefined;
        if (!layoutObj?.root) return undefined;
        return [{
            layout: layoutObj,
            slots: wLayout.slots.map(s => ({ slotId: s.slotId, element: s.element })),
        }];
    }, [wLayout, layoutRef, scopedLayout, fetchedLayout]);

    return <Wrapper>
        {!widget?.configuration?.hideLabel && <Typography><T>{field.label}</T></Typography>}
        {field.description && <FormHelperText sx={{ml: 0}}><T>{field.description}</T></FormHelperText>}
        <FieldsLayer
            schema={field.fields as ISchema}
            layoutElementId={field._hid}
            widgetLayout={widgetLayout}
            path={path}
            overrides={overrides}
        />

    </Wrapper>
}

const WrapperCard =  (props: {children: React.ReactNode}) => <DocumentWrapperCard className="documentWrapper">
    <HtmlComment text="Input Widget: FieldDocumentDefault" />
    <CardContent>
        {props.children}
    </CardContent>
</DocumentWrapperCard>;

const WrapperBox = (props: {children: React.ReactNode}) => <Box>{props.children}</Box>;