import type { IFieldsInputWidgetProps, IFieldVocabulary, IFieldWidget, IValues } from 'herp-types';
import { Autocomplete, TextField, createFilterOptions } from '@mui/material';
import { useMemo } from 'react';
import { useT } from '../../../translation/Translation';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { isFieldInputDisabled } from '../../FieldUtils';
import { useVocabularyTerms, type IVocabularyOption } from './useVocabularyTerms';

interface IConfiguration extends IValues {
    /** Wording of the entry that creates a new value. */
    addLabel?: string;
}

const filter = createFilterOptions<IVocabularyOption>();

/**
 * Picker for a shared value list, with "add" folded into the same control.
 *
 * The value stored is the term's stable KEY, never its label — a label may be
 * corrected later without touching a single record. Loading, curation
 * (allowedTerms), live refresh and creation live in `useVocabularyTerms`,
 * shared with the tags picker for multiple values.
 */
function FieldVocabularyDefault(
    props: IFieldsInputWidgetProps<string, IFieldVocabulary, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const {
        field, path, value, onChange, onBlur, onFocus,
        error, errorShow, focusingUsers, editedUsers, widget, formConfiguration,
    } = props;

    const selectedKeys = useMemo(() => (value ? [value] : []), [value]);
    const { options, mayExtend, creating, createError, clearCreateError, createTerm } = useVocabularyTerms({
        vocabulary: field.vocabulary,
        fieldOptions: field.options,
        selectedKeys,
    });

    const selected = useMemo<IVocabularyOption | null>(() => {
        if (!value) return null;
        return options.find(option => option.key === value)
            // A value whose term is gone still has to be shown, not swallowed.
            ?? { key: value, label: value };
    }, [options, value]);

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldVocabularyDefault" />
            <Autocomplete<IVocabularyOption, false, false, false>
                value={selected}
                options={options}
                loading={creating}
                disabled={isFieldInputDisabled(field, formConfiguration)}
                onFocus={onFocus}
                onBlur={() => onBlur(value, path)}
                getOptionLabel={(option) => option.label}
                isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
                onChange={(_event, chosen) => {
                    if (chosen?.create) {
                        return void createTerm(chosen.label).then(key => {
                            if (key) onChange(key, path);
                        });
                    }
                    clearCreateError();
                    if (!chosen) return onChange(null, path);
                    onChange(chosen.key, path);
                }}
                filterOptions={(available, params) => {
                    const filtered = filter(available, params);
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
                            : option.label}
                    </li>
                )}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={t(field.label)}
                        size="small"
                        margin="normal"
                        required={!field.optional}
                        error={!!createError || (errorShow && !!error)}
                        helperText={createError ?? (errorShow && error ? error : undefined)}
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

export default FieldVocabularyDefault;
