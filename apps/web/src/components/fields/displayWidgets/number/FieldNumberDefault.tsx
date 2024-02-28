import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldNumber } from '../../types/IFieldNumber';

interface IFieldNumberDefaultDisplayWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldNumberDefault(props: IFieldsDisplayWidgetProps<string, IFieldNumber, IFieldWidget<IFieldNumberDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;

    if (!value) {
        return null;
    }

    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";

    
    return <div>
        <HtmlComment text="Display Widget: FieldNumberDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}

            {field?.options?.prefix && field.options.prefix} 
             {String(value)} 
            {field?.options?.suffix && field.options.suffix} 

        </Typography>
    </div>;
}

export default FieldNumberDefault;