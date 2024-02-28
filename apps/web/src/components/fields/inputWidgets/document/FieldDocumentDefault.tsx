import { InputAdornment, Typography, Card, CardContent, Box, FormHelperText, styled } from '@mui/material';
import {  ISchema } from '../../ISchema';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { IFieldsInputWidgetProps, IFieldWidget } from "../../IFields";
import T from '../../../translation/Translation';
import { IFieldDocument } from '../../types/IFieldDocuments';
import { IValues } from '../../../../app/IApp';
import React from 'react';

const DocumentWrapperCard = styled(Card)(({theme}) => ({
    mb: 4,
    backgroundColor: "inherit"
}));

interface IFieldDocumentDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    disableCard?: boolean;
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

    if (widget?.configuration.disableCard) {
        Wrapper = WrapperBox;
    }

    return <Wrapper>
        {!widget?.configuration.hideLabel && <Typography><T>{field.label}</T></Typography>}
        {field.description && <FormHelperText sx={{ml: 0}}><T>{field.description}</T></FormHelperText>}
        <FieldsLayer 
            schema={field.fields as ISchema} 
            layoutElementId={field._hid} 
            path={path} 
            overrides={overrides}
        />
        
    </Wrapper>
}

const WrapperCard =  (props: {children: React.ReactNode}) => <DocumentWrapperCard className="documentWrapper">
    <CardContent>
        {props.children}
    </CardContent>
</DocumentWrapperCard>;

const WrapperBox = (props: {children: React.ReactNode}) => <Box>{props.children}</Box>;