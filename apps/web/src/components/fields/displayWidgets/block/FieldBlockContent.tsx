import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import { useDisplayState } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldBlock } from '../../types/IFieldBlock';


interface IFieldBlockDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldBlockContent(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts } = useDisplayState();
    
    return <div>
        <HtmlComment text="Display Widget: FieldBlockContent " />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}

        <DisplayFieldsLayer schema={field.fields} values={value} layouts={layouts} layoutElementId={field._hid} />
    </div>;
}

export default FieldBlockContent;