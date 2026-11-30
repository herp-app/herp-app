import type { IFieldBlock, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import type { SelectChangeEvent } from '@mui/material';
import { InputAdornment, FormControl, InputLabel, Select, MenuItem, FormHelperText } from '@mui/material';
import { useMemo } from 'react';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import FieldEditedUsers from '../../../forms/fieldsLayer/FieldEditedUsers';
import T from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { applyBlockVariantInputWidgets } from './blockVariantOverrides';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a block field: a select of the block variant and the fields of the
 * chosen variant. The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldBlockDefaultConfiguration extends IValues {
    /** Per-variant input-widget override. See `blockVariantOverrides.ts`. */
    variants?: Array<{ element: string; widget: string }>;
}

type Props = IFieldsInputWidgetProps<string , IFieldBlock, IFieldWidget<IFieldBlockDefaultConfiguration>>;

export default function FieldBlockDefault (props: Props) {
    const { field, path, errorShow, error, onChange, onBlur, onFocus, value, editedUsers, overrides, widget, formConfiguration} = props;
    const effectiveFields = useMemo(
        () => applyBlockVariantInputWidgets(field.fields, widget?.configuration?.variants),
        [field.fields, widget?.configuration?.variants],
    );
    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};
    const overrideProps = getOverrides("TextField", overrides, path);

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
                    disabled={isFieldInputDisabled(field, formConfiguration)}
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
            {value && effectiveFields[value] && <>
                <FieldsLayer
                    schema={{[value]: effectiveFields[value]} as ISchema}
                    layoutElementId={field._hid}
                    path={path}
                    overrides={overrides}
                 />
            </>}

    </div>;
}