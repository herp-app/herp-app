import { Typography } from '@mui/material';
import { IValues } from '../../../../app/IApp';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import FieldDisplay from '../../FieldDisplay';
import { FieldDisplayVariant, IFieldsDisplayWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldMultiple } from '../../types/IFieldMultiple';


interface IFieldMultipleDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    hideItemsLabel?: boolean;
    sortable?: boolean;
    variant?: FieldDisplayVariant;
}

function FieldMultipleDefault(props: IFieldsDisplayWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleDefaultConfiguration>>) {
    const { value, field, display, widget } = props;
    const variant = widget?.configuration?.variant ? widget.configuration.variant : "default";
    
    if (!value || (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, "items"))) {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldMultipleDefault " />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography 
            variant={variant === "default" ? "body1" : variant}
        >
            <T>{field.label}</T>
        </Typography>}
        {value.map((val, index) =>(
            <FieldDisplay 
                key={index} 
                field={field.items} 
                display={{
                    ...display,
                    hideLabel: widget?.configuration?.hideItemsLabel ? true
                        : display?.hideItemLabels ? true
                        : false,
                }} 
                value={val}
            />))}
    </div>;
}

export default FieldMultipleDefault;