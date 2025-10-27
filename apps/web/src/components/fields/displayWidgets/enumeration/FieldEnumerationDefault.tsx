import type { FieldDisplayVariant, IFieldEnumeration, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';

interface IFieldEnumerationDefaultDisplayWidgetConfiguration extends IValues {
    hideLabel?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldEnumerationDefault(props: IFieldsDisplayWidgetProps<string, IFieldEnumeration, IFieldWidget<IFieldEnumerationDefaultDisplayWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";

    if (!value) {
        return null;
    }
    
    return <div>
        <HtmlComment text="Display Widget: FieldEnumerationDefault " />
        <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><T>{field.label}</T>: </>}
            <T>{field.items[value]}</T>
        </Typography>
    </div>;
}

export default FieldEnumerationDefault;