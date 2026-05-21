import type { IFieldBlock, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { SelectChangeEvent } from '@mui/material';
import { InputAdornment, FormControl, InputLabel, Select, MenuItem, FormHelperText } from '@mui/material';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import FieldEditedUsers from '../../../forms/fieldsLayer/FieldEditedUsers';
import T from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';

interface IFieldBlockDefaultConfiguration extends IValues {
}

type Props = IFieldsInputWidgetProps<string , IFieldBlock, IFieldWidget<IFieldBlockDefaultConfiguration>>;

export default function FieldBlockDefault (props: Props) {
    const { field, path, errorShow, error, onChange, onBlur, onFocus, value, editedUsers, overrides} = props;
    let adornments: { startAdornment?: any, endAdornment?: any} = {};
    const overrideProps = getOverrides("TextField", overrides, path);

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const changeSelectedBlock = (event: SelectChangeEvent) => {
        const selectedField = event.target.value;
        onChange(selectedField);
    }

    const onBlurSelectedBlock = (selectedField: string) => {
        onBlur(selectedField);
    }

    const label = overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>;

    return <div>
            <FormControl fullWidth sx={{mt: 2, mb: 1}}>
                <InputLabel
                    error={!!error}
                    id={`${field.name}-label`}
                >
                  {label}
                </InputLabel>
                <Select
                    value={value ? value : ""}
                    labelId={`${field.name}-label`}
                    onChange={changeSelectedBlock}
                    error={!!error}
                    onBlur={(event: React.FocusEvent<HTMLInputElement>) => { onBlurSelectedBlock(event.target.value) }}
                    onFocus={onFocus}
                    label={label}
                >
                    {Object.entries(field.fields)
                        .filter(([fieldName]) => fieldName !== '_hid')
                        .map(([fieldName, blockField]) => (
                            <MenuItem key={fieldName} value={fieldName}><T>{blockField.label}</T></MenuItem>
                        ))}
                </Select>
                { errorShow && <FormHelperText error={!!error}>{error ? <T>{error}</T>  : field.description ? <T>{field.description}</T> : ""}</FormHelperText>}
            </FormControl>
            <FieldEditedUsers editors={editedUsers} />
            {value && field.fields[value] && <>
                <FieldsLayer 
                    schema={{[value]: field.fields[value]} as ISchema} 
                    layoutElementId={field._hid} 
                    path={path}
                    overrides={overrides}
                 />
            </>}

    </div>;
}