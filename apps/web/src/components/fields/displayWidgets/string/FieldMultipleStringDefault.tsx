import { Typography } from '@mui/material';
import { isOfType } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import T from '../../../translation/Translation';
import { IFieldsDisplayWidgetProps } from '../../IFields';
import { IFieldMultiple } from '../../types/IFieldMultiple';

function FieldMultipleStringDefault(props: IFieldsDisplayWidgetProps<Array<string>, IFieldMultiple>) {
    const { value, field, display } = props;
    
    if (!Array.isArray(value) && !isOfType<IFieldMultiple>(field, "items")) {
        return null;
    }

    return <div>
        <HtmlComment text="Display Widget: FieldMultipleStringDefault " />
        {display.hideLabel !== true && <Typography variant="h6" component="h2">
            <T>{field.label}</T>
        </Typography>}
        <Typography variant="body1">
            {value.map((val, index) => val + (index < value.length - 1 ? ", " : ""))}
        </Typography>
    </div>;
}

export default FieldMultipleStringDefault;