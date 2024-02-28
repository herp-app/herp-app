import { Typography } from '@mui/material';
import React from 'react';
import { useAppState } from '../../../../app/AppContext';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldDocument } from '../../types/IFieldDocuments';
import toStringifiedValue from '../toStringifiedValue';

interface IFieldDocumentDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldDocumentDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const appState = useAppState();

    if (typeof value !== "object") {
        return null;
    }

    const output = Object.entries(value).map(([key, val]) => {
        if (key.startsWith("_")) {
            return undefined;
        }
        const label = field.fields[key] && field.fields[key].label ? field.fields[key].label : key;
        if (typeof val !== "object") {
            return <React.Fragment key={key}><strong><T>{label}</T></strong>: {toStringifiedValue(val, field.fields[key], {appState})} </React.Fragment>
        }

        return undefined;
    }).filter(item => item);

    return <div>
        <HtmlComment text="Display Widget: FieldDocumentDefault " />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        <Typography variant="body1">
            {output}
        </Typography>
    </div>;
}

export default FieldDocumentDefault;