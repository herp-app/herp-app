import type { SelectChangeEvent } from '@mui/material';
import type { IFieldBlock, IFieldsInputWidgetProps, ISchema } from 'herp-types';
import { InputAdornment, FormControl, InputLabel, Select, MenuItem, FormHelperText, Grid } from '@mui/material';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import FieldEditedUsers from '../../../forms/fieldsLayer/FieldEditedUsers';
import T from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Input widget of a block field with a drop down of the block variants. The prefix and suffix may
 * hold context pills: useFieldAffixes resolves them.
 */


type Props = IFieldsInputWidgetProps<string , IFieldBlock>;

export default function FieldBlockDropDown (props: Props) {
    const { field, path, errorShow, error, onChange, onBlur, onFocus, value, editedUsers, overrides, formConfiguration} = props;
    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};
    const overrideProps = getOverrides("SelectField", overrides, path);

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const changeSelectedBlock = (event: SelectChangeEvent) => {
        const selectedField = event.target.value;
        onChange(selectedField);
    }

    const onBlurSelectedBlock = (selectedField: string) => {
        onBlur(selectedField);
    }

    // Auto select element when only one option is available
    if (Object.keys(field.fields).length === 1 && !value) {
        setTimeout(() => {
            onChange(Object.keys(field.fields)[0]);
        }, 100);
    }
    
    return <Grid container spacing={2}>
            <Grid item xs={3}>
                <FormControl fullWidth sx={{mt: 2, mb: 1}} variant="standard">
                    <InputLabel  
                        error={!!error}
                        id={`${field.name}-label`}
                    >
                            {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
                    </InputLabel>
                    <Select
                        value={value ? value : overrideProps?.placeholder ? overrideProps.placeholder : ""}
                        disabled={isFieldInputDisabled(field, formConfiguration)}
                        labelId={`${field.name}-label`}
                        onChange={changeSelectedBlock}
                        error={!!error}
                        onBlur={(event: React.FocusEvent<HTMLInputElement>) => { onBlurSelectedBlock(event.target.value) }}
                        onFocus={onFocus}
                        {...overrideProps ? overrideProps : {}}
                    >
                        {overrideProps?.placeholder && <MenuItem disabled value={overrideProps.placeholder} ><em><T>{overrideProps.placeholder}</T></em></MenuItem>}
                        {Object.entries(field.fields)
                            .filter(([fieldName]) => fieldName !== '_hid')
                            .map(([fieldName, blockField]) => (
                                <MenuItem key={fieldName} value={fieldName}><T>{blockField.label}</T></MenuItem>
                            ))}
                    </Select>
                    {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                    { errorShow && <FormHelperText error={!!error}>{error ? <T>{error}</T> : ""}</FormHelperText>}
                </FormControl>
                <FieldEditedUsers editors={editedUsers} />
            </Grid>
            <Grid item  xs={9}>
                {value && field.fields[value] && <>
                    <FieldsLayer 
                        schema={{[value]: field.fields[value]} as ISchema} 
                        layoutElementId={field.fields[value]._hid} 
                        path={path} 
                        overrides={overrides}
                    />
                </>}
            </Grid>

    </Grid>;
}