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
import { selectedKeysOf, selectionChanges } from './fieldSelectorPath';
import type { IFieldOption } from './fieldSelectorPath';
import useEntityFieldOptions from './useEntityFieldOptions';

/**
 * @file Input widget of a list of field keys: a searchable list of the fields of an entity with a
 * checkbox each, which stays open while fields are ticked, and the picked fields as chips. The
 * entity comes from a reference field of the same form (`entityField`, see entityPathOf). A key
 * the entity no longer has stays as a chip, so it can be seen and removed. With the widget option
 * `paths` the list also takes a typed path into a field (`customer._label`) or a record key
 * (`_label`, `_hid`) on Enter; what counts as a path is decided in selectedKeysOf, and a refused
 * entry adds nothing. The widget option `fieldTypes` narrows the list to fields of the named
 * types; a typed path must then start with one of them.
 */

interface IMultipleFieldSelectorConfiguration extends IValues {
    entityField?: string;
    /** Also take typed paths into a field of the entity. Off by default. */
    paths?: boolean;
    /** Only fields of these types are offered. Every field when empty. */
    fieldTypes?: string[];
}

function FieldMultipleFieldSelector(props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IMultipleFieldSelectorConfiguration>>) {
    const t = useT();
    const { value, field, error, errorShow, schemaPath, onBlur, onFocus, editedUsers, focusingUsers, widget, formConfiguration } = props;
    const path = useMemo(() => props.path ?? [], [props.path]);
    const formActions = useFormActions();
    const selected = useMemo(() => (Array.isArray(value) ? value : []), [value]);
    const { options, hasEntity } = useEntityFieldOptions(widget?.configuration?.entityField ?? 'entity', path, widget?.configuration?.fieldTypes);
    const paths = widget?.configuration?.paths === true;
    const disabled = isFieldInputDisabled(field, formConfiguration) || !hasEntity;
    const picked: IFieldOption[] = useMemo(
        () => selected.map((key) => options.find((option) => option.key === key) ?? { key, label: key }),
        [selected, options],
    );

    // In the free entry mode of `paths` the list hands over a typed value as a plain string.
    const change = (next: ReadonlyArray<IFieldOption | string>) => {
        const { added, removedIndexes } = selectionChanges(selected, selectedKeysOf(next, options, paths));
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
            freeSolo={paths}
            // Free entry would drop the open button and keep an unfinished text after leaving the field.
            forcePopupIcon
            clearOnBlur
            id={getHid(field._hid)}
            options={options}
            value={picked}
            disabled={disabled}
            disableCloseOnSelect
            isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
            getOptionLabel={(option) => (typeof option === "string" ? option : `${option.label} (${option.key})`)}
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
