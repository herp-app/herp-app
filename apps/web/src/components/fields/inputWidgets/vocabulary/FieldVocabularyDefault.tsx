import type { IFieldsInputWidgetProps, IFieldVocabulary, IFieldWidget, IValues } from 'herp-types';
import { Autocomplete } from 'herp-ui';
import { useMemo, useState } from 'react';
import { useT } from '../../../translation/Translation';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import type { FieldInputMargin } from '../../FieldUtils';
import { getTextFieldOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { getHid } from '../../../../utils/helper';
import { useFieldPresentation } from '../../fieldPresentation';
import { useVocabularyTerms, type IVocabularyOption } from './useVocabularyTerms';
import styles from '../inputSpacing.module.css';

/**
 * @file Input widget of a vocabulary field (a shared value list) on herp-ui's Autocomplete: the
 * label above the box like every kit field (no floating MUI label, designer 2026-11-19), and "add"
 * folded into the same control as a last option "Add „typed“" while the list may be extended.
 */

interface IConfiguration extends IValues {
    /** Wording of the entry that creates a new value. */
    addLabel?: string;
}

/** The outer spacing classes of the herp-ui field root, as in FieldStringDefault. */
const marginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormal,
    dense: styles.spacingDense,
    none: undefined,
};

const labelledMarginClassName: Record<FieldInputMargin, string | undefined> = {
    normal: styles.spacingNormalLabelled,
    dense: styles.spacingDenseLabelled,
    none: undefined,
};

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
        field, value, onChange, onBlur, onFocus, overrides,
        error, errorShow, focusingUsers, editedUsers, widget, formConfiguration,
    } = props;
    const path = props.path ? props.path : [];
    const [typed, setTyped] = useState("");

    const textFieldOverrides = getTextFieldOverrides(overrides, path);
    const { externalLabel, compact } = useFieldPresentation();
    const label = externalLabel ? undefined : t(field.label);
    const hideLabel = externalLabel || textFieldOverrides.props.hideLabel;
    const labelVisible = !!label && !hideLabel;
    const margin = compact || externalLabel ? "none" : textFieldOverrides.margin ?? "normal";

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

    // While the list may be extended, a typed text that is no term yet becomes the last option.
    const shownOptions = useMemo<IVocabularyOption[]>(() => {
        const text = typed.trim();
        const exists = options.some(option => option.label.toLowerCase() === text.toLowerCase());
        return mayExtend && text && !exists && text !== selected?.label
            ? [...options, { key: `__create__${text}`, label: text, create: true }]
            : options;
    }, [options, typed, mayExtend, selected]);

    const invalid = !!createError || !!(errorShow && error);
    const helperText = createError ?? (errorShow && error ? t(error) : undefined);
    const addLabel = widget?.configuration?.addLabel ? t(widget.configuration.addLabel) : t('Add');

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldVocabularyDefault" />
            <Autocomplete<IVocabularyOption>
                id={getHid(field._hid)}
                className={(labelVisible ? labelledMarginClassName : marginClassName)[margin]}
                label={label}
                hideLabel={hideLabel}
                size={compact ? "small" : undefined}
                required={!field.optional}
                disabled={isFieldInputDisabled(field, formConfiguration)}
                error={invalid}
                helperText={helperText}
                options={shownOptions}
                value={selected}
                loading={creating}
                getOptionLabel={(option) => option.label}
                getOptionKey={(option) => option.key}
                isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
                // The "add" entry always shows; the terms filter by the typed text.
                filterOptions={(option, query) => option.create === true || option.label.toLowerCase().includes(query.trim().toLowerCase())}
                renderOption={(option) => option.create ? `${addLabel} „${option.label}“` : option.label}
                onInputChange={(text) => setTyped(text)}
                onChange={(chosen) => {
                    if (chosen?.create) {
                        void createTerm(chosen.label).then(key => {
                            if (key) onChange(key, path);
                        });
                        return;
                    }
                    clearCreateError();
                    onChange(chosen ? chosen.key : null, path);
                }}
                endAdornment={<FieldFocusingUsers focusing={focusingUsers} />}
                onFocus={onFocus}
                onBlur={() => onBlur(value, path)}
                noOptionsText={t("No results")}
                openLabel={t("Show options")}
                clearLabel={t("Clear")}
            />
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldVocabularyDefault;
