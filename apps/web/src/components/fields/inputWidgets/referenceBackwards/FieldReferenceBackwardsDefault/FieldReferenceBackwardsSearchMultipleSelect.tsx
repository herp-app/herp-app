import type { IFieldReferenceBackwardsViewFormConfiguration } from './FieldReferenceBackwardsViewForm';
import type { IFieldMultiple, IFieldReferenceBackwards, IFieldsInputWidgetProps, IFieldWidget } from 'herp-types';
import { parseContentType } from 'herp-types';
import { TextField, InputAdornment } from '@mui/material';
import  { useState, useMemo } from 'react';
import { useFormActions } from '../../../../forms/formContext/FormContext';
import Autocomplete from '@mui/material/Autocomplete';
import { useT } from '../../../../translation/Translation';
import FieldFocusingUsers from '../../../../forms/fieldsLayer/FieldFocusingUsers';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import { getOverrides } from '../../../FieldUtils';
import { isOfType, getHid } from '../../../../../utils/helper';
import useContent from '../../../../../utils/useContent';
import useFieldAffixes from '../../../useFieldAffixes';
import { derivePopulatePaths } from '../../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../../utils/useReferenceLabel';

/**
 * @file Backwards-reference input widget that offers the referencing records in a searchable
 * multiple select.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 * The options are named by the widget's label override (`labelTemplate`), else by their own label.
 */

type Option = {
    key: string;
    label: string;
}

function FieldReferenceBackwardsSearchMultipleSelect(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const t = useT();
    const { value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, overrides, widget } = props;
    const fieldValue: Array<string> = useMemo(() => (value === undefined || value === null) ? [] : Array.isArray(value) ? value : [value], [value]);
    const path = props.path ? props.path : [];
    const [, setNumberOfElements] = useState<number>(value ? value.length : 0);
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);

    const referenceField = isOfType<IFieldMultiple>(field, "items") ? field.items : field;
    
    const referenceRef = parseContentType(referenceField.reference.type);
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const {data: optionsData} = useContent(`/content/${referenceRef?.bundle}/${referenceRef?.entity}`, populate.length > 0 ? { populate } : undefined);

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const addElement = (value: string) => {
        setNumberOfElements(elementsCount => {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value });
            return elementsCount + 1;
        });
    };

    const removeElement = (index: number) => {
        formActions.touched(path);
        setNumberOfElements(elementsCount => {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
            return elementsCount - 1;
        });
    };

    const options = optionsData?.data ? optionsData.data.map((item) => ({key: getHid(item._hid), label: labelOf(item)})) : [];
    const values: Array<Option> = fieldValue.map(key => {
        const found = options.find(o => o.key === key);
        if (!found) return {key, label: key};
        
        return found;
    });
    
    return <>
        <Autocomplete
            multiple
            id={getHid(field._hid)}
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