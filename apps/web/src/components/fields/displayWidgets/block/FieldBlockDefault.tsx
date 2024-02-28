import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldBlock } from '../../types/IFieldBlock';

interface IFieldBlockDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldBlockDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const selectedKey = Object.keys(value).filter(item => !item.startsWith("_"))[0];
    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";

    return <div>
        <HtmlComment text="Display Widget: FieldBlockDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}

            <T>{field.fields[selectedKey].label ? field.fields[selectedKey].label : selectedKey}</T>

        </Typography>
    </div>;
}

export default FieldBlockDefault;