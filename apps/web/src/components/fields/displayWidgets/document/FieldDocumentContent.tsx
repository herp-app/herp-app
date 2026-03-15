import type { IFieldDocument, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { useDisplayState } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import T from '../../../translation/Translation';

interface IFieldDocumentContentWidgetConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldDocumentContent(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts2 } = useDisplayState();

    if (typeof value !== "object") {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldDocumentContent" />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        <DisplayFieldsLayer schema={field.fields} values={value} layouts2={layouts2} layoutElementId={field._hid} />
    </div>;
}

export default FieldDocumentContent;