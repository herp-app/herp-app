import type { IFieldStringDefaultConfiguration } from '../string/FieldStringDefault';
import type { IFieldsInputWidgetProps, IFieldString, IFieldWidget } from 'herp-types';
import { TextField } from '@mui/material';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import FieldStringDefault from '../string/FieldStringDefault';
import { useFormInitialValues } from '../../../forms/formContext/FormContext';
import { getHid } from '../../../../utils/helper';

/**
 * @file Default input widget of a serial field: read-only (the value is generated on save), a plain
 * string input in search forms.
 */

function FieldSerialNumberDefaultCreate(props: IFieldsInputWidgetProps<string, IFieldString, IFieldWidget<IFieldStringDefaultConfiguration>>) {
    const t = useT();
    const { field, error, errorShow, initialValue, overrides, path} = props;
    const recordHid = getHid(useFormInitialValues());
    const hasValue = initialValue !== null && initialValue !== undefined;
    // A sensitive serial (an api-key secret) is handed out once, in the response that
    // creates the record; no later read carries it. On a saved record a missing value
    // is therefore hidden, not one that is still to be generated.
    const hidden = !hasValue && field.sensitive === true && recordHid !== "";
    const fieldValue = hasValue
        ? initialValue
        : t(hidden ? "hidden — shown once at creation" : "will be created after document is saved");
    const overrideProps = getOverrides("TextField", overrides, path);

    return <TextField
        id={getHid(field._hid)}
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
