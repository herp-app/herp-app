import type { IFieldBlock, IFieldsDisplayWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { Typography } from '@mui/material';
import HtmlComment from '../../../../utils/HtmlComment';
import { useAtomValue } from 'jotai';
import { displayStateAtom } from '../../../displays/DisplayContext';
import DisplayFieldsLayer from '../../../displays/DisplayFieldsLayer';
import T from '../../../translation/Translation';


interface IFieldBlockDefaultWidgetConfiguration extends IValues {
    hideLabel?: boolean;
}

function FieldBlockContent(props: IFieldsDisplayWidgetProps<IValues, IFieldBlock, IFieldWidget<IFieldBlockDefaultWidgetConfiguration>>) {
    const { value, field, display, widget } = props;
    const { layouts } = useAtomValue(displayStateAtom);

    return <div>
        <HtmlComment text={`Display Widget: FieldBlockContent ${field._hid.toString()} `} />
        {!(display.hideLabel === true || widget?.configuration?.hideLabel === true) && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}

        <DisplayFieldsLayer schema={field.fields} values={value} layouts={layouts} layoutElementId={field._hid} />
    </div>;
}

export default FieldBlockContent;