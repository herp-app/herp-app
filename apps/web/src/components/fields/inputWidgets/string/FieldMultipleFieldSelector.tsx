import type { IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { useMemo } from 'react';
import { Autocomplete, Checkbox, Chip, InputAdornment, TextField } from '@mui/material';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import { useT } from '../../../translation/Translation';
import { isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import HtmlComment from '../../../../utils/HtmlComment';
import { selectionChanges } from './fieldSelectorPath';
import type { IFieldOption } from './fieldSelectorPath';
import useEntityFieldOptions from './useEntityFieldOptions';

/**
 * @file Input widget of a list of field keys: a searchable list of the fields of an entity with a
 * checkbox each, which stays open while fields are ticked, and the picked fields as chips. The
 * entity comes from a reference field of the same form (`entityField`, see entityPathOf). A key
 * the entity no longer has stays as a chip, so it can be seen and removed.
 */

interface IMultipleFieldSelectorConfiguration extends IValues {
    entityField?: string;
}

function FieldMultipleFieldSelector(props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IMultipleFieldSelectorConfiguration>>) {
    const t = useT();
    const { value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, widget, formConfiguration } = props;
    const path = useMemo(() => props.path ?? [], [props.path]);
    const formActions = useFormActions();
    const selected = useMemo(() => (Array.isArray(value) ? value : []), [value]);
    const { options, hasEntity } = useEntityFieldOptions(widget?.configuration?.entityField ?? 'entity', path);
    const disabled = isFieldInputDisabled(field, formConfiguration) || !hasEntity;
    const picked: IFieldOption[] = useMemo(
        () => selected.map((key) => options.find((option) => option.key === key) ?? { key, label: key }),
        [selected, options],
    );

    const change = (next: ReadonlyArray<IFieldOption>) => {
        const { added, removedIndexes } = selectionChanges(selected, next.map((option) => option.key));
        if (removedIndexes.length > 0) formActions.touched(path);
        for (const index of removedIndexes) {
            formActions.removeValueFromMultiple({ schemaPath, fieldPath: [...path, index.toString()] });
        }
        for (const key of added) {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: key });
        }
    };

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <HtmlComment text="Input Widget: FieldMultipleFieldSelector" />
        <Autocomplete
            multiple
            id={getHid(field._hid)}
            options={options}
            value={picked}
            disabled={disabled}
            disableCloseOnSelect
            isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
            getOptionLabel={(option) => `${option.label} (${option.key})`}
            onChange={(_event, next) => change(next)}
            renderOption={(optionProps, option, { selected: ticked }) => {
                const { key, ...rest } = optionProps;
                return <li key={key} {...rest}>
                    <Checkbox size="small" checked={ticked} sx={{ mr: 1 }} />
                    {option.label} <em style={{ opacity: 0.6, marginLeft: 6 }}>({option.key})</em>
                </li>;
            }}
            renderTags={(tags, getTagProps) => tags.map((option, index) => {
                const { key, ...tagProps } = getTagProps({ index });
                return <Chip key={key} label={option.label} {...tagProps} size="small" />;
            })}
            renderInput={(params) => (
                <TextField
                    {...params}
                    margin="normal"
                    required={!field.optional}
                    label={t(field.label)}
                    error={!!(errorShow && error)}
                    helperText={
                        errorShow && error ? t(error)
                            : !hasEntity ? t("Select an entity first")
                                : field.description ? t(field.description) : ""
                    }
                    onFocus={onFocus}
                    onBlur={() => onBlur([...selected])}
                    InputProps={{
                        ...params.InputProps,
                        endAdornment: (
                            <>
                                {params.InputProps.endAdornment}
                                <InputAdornment position="end">
                                    <FieldFocusingUsers focusing={focusingUsers} />
                                </InputAdornment>
                            </>
                        ),
                    }}
                />
            )}
        />
    </FieldEditedUsersDefaultWrapper>;
}

export default FieldMultipleFieldSelector;
