import type { IFieldMultiple, IFieldsInputWidgetProps, IFieldVocabulary, IFieldWidget, IValues } from 'herp-types';
import { Autocomplete, Chip, TextField, createFilterOptions } from '@mui/material';
import { useMemo, useState } from 'react';
import { useT } from '../../../translation/Translation';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import { useVocabularyTerms, type IVocabularyOption } from './useVocabularyTerms';
import { isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';

/**
 * @file Tags picker for a list of vocabulary values.
 */

interface IConfiguration extends IValues {
    /** Wording of the entry that creates a new value. */
    addLabel?: string;
}

const filter = createFilterOptions<IVocabularyOption>();

/**
 * Tags picker for a LIST of vocabulary values — the fast way to enter several
 * keys of a shared list (modelled on the enumeration tags widget, chips kept
 * plain grey). Stored are the terms' stable KEYS. Loading, curation
 * (allowedTerms), live refresh and creation come from `useVocabularyTerms`,
 * shared with the single-value picker — including "add" folded into the input.
 */
function FieldVocabularyMultipleTags(
    props: IFieldsInputWidgetProps<Array<string>, IFieldMultiple, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const {
        field, value, schemaPath, onBlur, onFocus,
        error, errorShow, focusingUsers, editedUsers, widget, formConfiguration,
    } = props;
    const path = props.path ? props.path : [];
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const formActions = useFormActions();
    const fieldValue = useMemo<Array<string>>(() => (Array.isArray(value) ? value : []), [value]);
    const [, setNumberOfElements] = useState<number>(fieldValue.length);

    const itemField = field.items as IFieldVocabulary;
    const { options, mayExtend, creating, createError, clearCreateError, createTerm } = useVocabularyTerms({
        vocabulary: itemField?.vocabulary,
        fieldOptions: itemField?.options,
        selectedKeys: fieldValue,
    });

    const addElement = (key: string) => {
        setNumberOfElements(elementsCount => {
            formActions.addValueToMultiple({ schemaPath, fieldPath: [...path], value: key });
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

    const values = useMemo<Array<IVocabularyOption>>(() => fieldValue.map(key =>
        options.find(option => option.key === key)
            // A stored key whose term is gone still has to be shown, not swallowed.
            ?? { key, label: key },
    ), [fieldValue, options]);

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldVocabularyMultipleTags" />
            <Autocomplete<IVocabularyOption, true, false, false>
                multiple
                id={getHid(field._hid) || undefined}
                value={values}
                options={options}
                loading={creating}
                disabled={disabled}
                disableCloseOnSelect
                getOptionLabel={(option) => option.label}
                isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
                onChange={(_event, next, reason) => {
                    if (!Array.isArray(next)) return;
                    if (next.length > fieldValue.length) {
                        const added = next[next.length - 1];
                        if (added.create) {
                            return void createTerm(added.label).then(key => {
                                if (key) addElement(key);
                            });
                        }
                        clearCreateError();
                        addElement(added.key);
                        return;
                    }
                    // Backspace removes the LAST chip; chip deletes go through
                    // their own onDelete with the exact index.
                    if (reason === 'removeOption' || reason === 'clear') {
                        removeElement(next.length);
                    }
                }}
                filterOptions={(available, params) => {
                    // Already-picked keys leave the offer — the list is a SET.
                    const remaining = available.filter(option => !fieldValue.includes(option.key));
                    const filtered = filter(remaining, params);
                    const typed = params.inputValue.trim();
                    const exists = available.some(option => option.label.toLowerCase() === typed.toLowerCase());
                    if (mayExtend && typed && !exists) {
                        filtered.push({
                            key: `__create__${typed}`,
                            label: typed,
                            create: true,
                        });
                    }
                    return filtered;
                }}
                renderOption={(optionProps, option) => (
                    <li {...optionProps} key={option.key}>
                        {option.create
                            ? `${widget?.configuration?.addLabel || t('Add')} "${option.label}"`
                            : <Chip label={option.label} size="small" variant="outlined" />}
                    </li>
                )}
                renderTags={(tagged, getTagProps) => tagged.map((option, index) => {
                    const { key: tagKey, ...tagProps } = getTagProps({ index });
                    return <Chip
                        key={tagKey}
                        label={option.label}
                        {...tagProps}
                        color="default"
                        size="small"
                        onDelete={disabled ? undefined : () => removeElement(index)}
                    />;
                })}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={t(field.label)}
                        size="small"
                        margin="normal"
                        required={!field.optional}
                        error={!!createError || (errorShow && !!error)}
                        helperText={createError ?? (errorShow && error ? t(error) : field.description ? t(field.description) : undefined)}
                        onFocus={onFocus}
                        onBlur={() => onBlur([...fieldValue], path)}
                        InputProps={{
                            ...params.InputProps,
                            endAdornment: (
                                <>
                                    <FieldFocusingUsers focusing={focusingUsers} />
                                    {params.InputProps.endAdornment}
                                </>
                            ),
                        }}
                    />
                )}
            />
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldVocabularyMultipleTags;
