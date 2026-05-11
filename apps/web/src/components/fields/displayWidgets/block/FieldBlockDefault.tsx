import type { DisplayLabelMode, IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { FieldDisplayLabel, resolveDisplayLabel } from '../FieldDisplayLabel';

interface IFieldBlockDefaultWidgetConfiguration extends IValues {
    displayLabel?: DisplayLabelMode;
}

function FieldBlockDefault(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const labelMode = resolveDisplayLabel(widget, display);
    const selectedKey = value ? Object.keys(value).filter((item) => !item.startsWith('_'))[0] : undefined;
    const hasValue = !!selectedKey;

    return (
        <div>
            <HtmlComment text="Display Widget: FieldBlockDefault " />
            <FieldDisplayLabel field={field} hasValue={hasValue} mode={labelMode}>
                <Typography variant="body1" component="span">
                    {hasValue && <T>{field.fields[selectedKey]?.label ? field.fields[selectedKey].label : selectedKey}</T>}
                </Typography>
            </FieldDisplayLabel>
        </div>
    );
}

export default FieldBlockDefault;
