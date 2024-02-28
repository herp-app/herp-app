import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldString } from '../../types/IFieldString';

interface IFieldStringDefaultDisplayWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
    maxLength?: number;
}

function FieldStringDefault(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;

    if (!value) {
        return null;
    }

    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";
    const maxLength = widget?.configuration?.maxLength ? widget.configuration.maxLength : -1;
    
    // Stringify the values because this widget is also used by other field types.
    const valueStringified = value ? String(value).split("") : [];
    const fadeOutCharacter = 5;
    const valueToPrint = maxLength > 0 && valueStringified.length > maxLength ? valueStringified.slice(0, (maxLength - fadeOutCharacter)).join("") : valueStringified.join("");
    const lastCharacters = maxLength > 0 && valueStringified.length > maxLength ? valueStringified.slice((maxLength - fadeOutCharacter), maxLength).join("") : undefined;

    if (!value) {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldStringDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><strong><T>{field.label}</T>: </strong></>}

            {field?.options?.prefix && field.options.prefix} 
            {valueToPrint} 

            {lastCharacters && <Typography 
                variant={variant === "default" ? "body1" : variant}
                component="span"
                sx={{
                    maskImage:"linear-gradient(to left, rgba(0, 0, 0, 0), rgba(0, 0, 0, 1))",
                }}
            >
                {lastCharacters}
            </Typography>}

            {field?.options?.suffix && field.options.suffix} 
        </Typography>
    </div>
}

export default FieldStringDefault;