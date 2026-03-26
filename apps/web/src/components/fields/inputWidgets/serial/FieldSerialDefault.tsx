import type { IFieldStringDefaultConfiguration } from '../string/FieldStringDefault';
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget } from 'herp-types';
import { TextField } from '@mui/material';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import FieldStringDefault from '../string/FieldStringDefault';

function FieldSerialNumberDefaultCreate(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { field, error, errorShow, initialValue, overrides, path} = props;
    const fieldValue = (initialValue === null || initialValue === undefined) ? t("will be created after document is saved") : initialValue;
    const overrideProps = getOverrides("TextField", overrides, path);
    
    return <TextField
        id={field._hid.toString()}
        label={t(field.label)}
        error={errorShow && error ? true : false}
        helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
        margin="normal"
        sx={{width: "100%"}}
        value={fieldValue}
        disabled
        {...overrideProps ? overrideProps : {}}
    />;
}

function FieldSerialNumberDefault(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const { formConfiguration } = props;

    if (formConfiguration.mode === "search") {
        return <FieldStringDefault {...props} />    
    }

    return <FieldSerialNumberDefaultCreate {...props} />;
}

export default FieldSerialNumberDefault;