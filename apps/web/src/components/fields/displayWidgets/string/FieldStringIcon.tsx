import type { IFieldsDisplayWidgetProps, IFieldString, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import Icon from '../../../../ui/Icon';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';

interface IFieldStringIconDisplayConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldStringIcon(props: IFieldsDisplayWidgetProps<string, IFieldString, IFieldWidget<IFieldStringIconDisplayConfiguration>>) {
    const { value, field, display, widget } = props;

    if (!value) {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldStringIcon" />
        <Typography component="span" variant="body1" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
            {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <><strong><T>{field.label}</T>: </strong></>}
            <Icon>{value}</Icon>
        </Typography>
    </div>;
}

export default FieldStringIcon;
