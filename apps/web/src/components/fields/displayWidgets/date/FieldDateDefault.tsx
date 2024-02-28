import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldString } from '../../types/IFieldString';

interface IFieldDateDefaultDisplayWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldDateDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldDateDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const date = new Date(value);

    if (!value) {
        return null;
    }

    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";


    return <div>
        <HtmlComment text="Display Widget: FieldDateDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}
            {field?.options?.prefix && field.options.prefix} 
            <T replace={{
                "$year": date.getFullYear(),
                "$month": ("0"+(date.getMonth()+1)).slice(-2),
                "$day": ("0" + date.getDate()).slice(-2),
                "$hour": ("0" + date.getHours()).slice(-2),
                "$minutes": ("0" + date.getMinutes()).slice(-2),
                "$seconds": ("0" + date.getSeconds()).slice(-2),
            }}>$year-$month-$day at $hour:$minutes:$seconds</T>

            {field?.options?.suffix && field.options.suffix} 
        </Typography>
    </div>;
}

export default FieldDateDefault;