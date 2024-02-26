import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import { useDisplayState } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldDocument } from '../../types/IFieldDocuments';

interface IFieldDocumentContentWidgetConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldDocumentContent(props: IFieldsDisplayWidgetProps<IValues, IFieldDocument, IFieldWidget<IFieldDocumentContentWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts } = useDisplayState();

    if (typeof value !== "object") {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldDocumentContent" />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        <DisplayFieldsLayer schema={field.fields} values={value} layouts={layouts} layoutElementId={field._hid} />
    </div>;
}

export default FieldDocumentContent;