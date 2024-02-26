import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormDispatch } from '../../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import { IFieldsInputWidgetProps, IFieldWidget } from "../../../IFields";
import { t } from '../../../../translation/Translation';
import FieldFocusingUsers from '../../../../forms/fieldsLayer/FieldFocusingUsers';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import { IFieldMultiple } from '../../../types/IFieldMultiple';
import { getOverrides } from '../../../FieldUtils';
import { IFieldReferenceBackwards } from '../../../types/IFieldReferenceBackwards';
import { IFieldReferenceBackwardsViewFormConfiguration } from './FieldReferenceBackwardsViewForm';
import { getLabel, isOfType } from '../../../../../utils/helper';
import useContent from '../../../../../utils/useContent';

type Option = {
    key: string;
    label: string;
}

function FieldReferenceBackwardsSearchMultipleSelect(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const { value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, overrides } = props;
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : Array.isArray(value) ? value : [value], [value]);
    const path = props.path ? props.path : [];
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const setForm = useFormDispatch();
    const overrideProps = getOverrides("TextField", overrides, path);

    const referenceField = isOfType<IFieldMultiple>(field, "items") ? field.items : field;
    
    const [, bundle, entity] = referenceField.reference.type.split("__");
    const {data: optionsData} = useContent(`/content/${bundle}/${entity}` );

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            setForm({
                type: "ADD_VALUE_TO_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: [...path],
                 value,
                 source: "local",
            });
            return elementsCount + 1
        });
    }

    const removeElement = (index: number) => {
        setForm({
            type: "TOUCHED",
            fieldPath: path,
        });
        setNumberOfElements(elementsCount => {
            setForm({
                type: "REMOVE_VALUE_FROM_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: [...path, index.toString()],
                 source: "local",
            });
            return elementsCount - 1
        });
    }

    const options = optionsData?.data ? optionsData.data.map((item) => ({key: item._hid.toString(), label: getLabel(item, referenceField.reference.labelField)})) : [];
    const values: Array<Option> = fieldValue.map(key => {
        const found = options.find(o => o.key === key);
        if (!found) return {key, label: key};
        
        return found;
    });
    
    return <>
        <Autocomplete
            multiple
            id={field._hid.toString()}
            options={options}
            getOptionLabel={(option) => option.label}
            value={values}
            disableCloseOnSelect
            renderInput={(params) => (
                <TextField 
                    {...params} 
                    required={field.optional ? false : true} 
                    error={errorShow && error ? true : false} 
                    helperText={errorShow && error ? t(error, {"$min": field?.options?.min ? field.options.min : 0, "$max": field?.options?.max ? field.options.max : 9999999999}) : field.description ? t(field.description) : ""} 
                    margin="normal" 
                    label={t(field.label)}  
                    onBlur={() => { onBlur([...fieldValue]);}}
                    onFocus={onFocus}
                    InputProps={{
                        ...adornments,
                        ...params.InputProps,
                        endAdornment: (
                            <>
                                {adornments.endAdornment}
                                {params.InputProps.endAdornment}
                                <InputAdornment position="end">
                                    <FieldFocusingUsers focusing={focusingUsers} />
                                </InputAdornment>
                            </>
                        )
                    }}
                    {...overrideProps ? overrideProps : {}}
                />
            )}

            onChange={(event: any, newValue) => { 
                if (Array.isArray(newValue)) {
                    if (newValue.length > fieldValue.length) {
                        // @ts-ignore
                        addElement(newValue[newValue.length - 1].key);
                    }
                    if (newValue.length <= fieldValue.length) {
                        // @ts-ignore
                        removeElement(newValue.length);
                    }
                }
            }}
        />
        <FieldEditedUsers editors={editedUsers} />
    </>
    }

export default FieldReferenceBackwardsSearchMultipleSelect;