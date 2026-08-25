import type { IFieldsInputWidgetProps, IFieldVocabulary, IFieldWidget, IValues } from 'herp-types';
import { Autocomplete, TextField, createFilterOptions } from '@mui/material';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Axios from 'axios';
import Config from '../../../../Config';
import { useT } from '../../../translation/Translation';
import useConfiguration from '../../../../utils/useConfiguration';
import HtmlComment from '../../../../utils/HtmlComment';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';

interface IConfiguration extends IValues {
    /** Wording of the entry that creates a new value. */
    addLabel?: string;
}

interface ITerm {
    label?: string;
    active?: boolean;
}

interface IVocabularyResponse {
    vocabulary: string;
    terms: Record<string, ITerm>;
    abilities: { extend: boolean; manage: boolean };
}

/** What the combobox works with: the stored key plus its readable label. */
interface IOption {
    key: string;
    label: string;
    /** Set on the synthetic "add this" entry. */
    create?: boolean;
}

const filter = createFilterOptions<IOption>();

/**
 * Picker for a shared value list, with "add" folded into the same control.
 *
 * The value stored is the term's stable KEY, never its label — a label may be
 * corrected later without touching a single record. Creating a term goes
 * through its own endpoint FIRST and only then sets the value: a term must
 * never come into existence as a side effect of saving the surrounding record,
 * or every typo would enrich the shared list permanently.
 */
function FieldVocabularyDefault(
    props: IFieldsInputWidgetProps<string, IFieldVocabulary, IFieldWidget<IConfiguration>>,
) {
    const t = useT();
    const {
        field, path, value, onChange, onBlur, onFocus,
        error, errorShow, focusingUsers, editedUsers, widget, updating,
    } = props;

    const [creating, setCreating] = useState(false);
    /** Failure of the last "add" attempt, shown inline under the input. */
    const [createError, setCreateError] = useState<string>();
    const { data, refetch } = useConfiguration<IVocabularyResponse>(
        field.vocabulary ? `/vocabularies/${field.vocabulary}` : undefined,
        // Terms are data, not configuration: another user may have added or
        // retired one since the app-wide Infinity staleTime last fetched.
        { staleTime: 0, refetchOnMount: "always" },
    );

    // Term changes now emit content events (curation, another user's add) —
    // refresh the list live instead of waiting for the next mount. Matches by
    // hid; a legacy name-configured field simply never matches, harmlessly.
    useSystemEvents(["content"], ["update"], (event) => {
        if (field.vocabulary && event.payload?.content === field.vocabulary) {
            void refetch();
        }
    });

    // A curated subset (options.allowedTerms) pins this field to specific
    // keys — and a curated field never offers "add new": a fresh term would
    // land in the vocabulary but outside the subset, unusable right here.
    // EMPTY means unset: the settings form emits an empty list for an
    // untouched picker, which must not lock the field.
    const configuredTerms = field.options?.allowedTerms;
    const allowedTerms = Array.isArray(configuredTerms) && configuredTerms.length > 0
        ? configuredTerms as Array<string>
        : undefined;
    const mayExtend = !!data?.abilities?.extend && field.options?.allowExtend !== false && !allowedTerms;

    const options = useMemo<Array<IOption>>(() => {
        const terms = data?.terms ?? {};
        return Object.entries(terms)
            // A deactivated term stays selectable only where it is already the
            // value — retiring one must not silently change existing records.
            .filter(([key, term]) => term?.active !== false || key === value)
            // The curated subset narrows the offer; the stored value stays
            // visible even outside it (same rule as deactivated terms).
            .filter(([key]) => !allowedTerms || allowedTerms.includes(key) || key === value)
            .map(([key, term]) => ({ key, label: String(term?.label ?? key) }));
    }, [data, value, allowedTerms]);

    /**
     * A key we hold but do not know is most likely a term another user just
     * added — collaboration hands over the key, not the list. Reload once per
     * unknown key so the label appears instead of the raw key; once per key,
     * because a term that is genuinely gone would otherwise refetch forever.
     */
    const reloadedForRef = useRef<Set<string>>(new Set());
    useEffect(() => {
        if (!value || !data?.terms) return;
        if (value in data.terms || reloadedForRef.current.has(value)) return;
        reloadedForRef.current.add(value);
        void refetch();
    }, [value, data, refetch]);

    const selected = useMemo<IOption | null>(() => {
        if (!value) return null;
        return options.find(option => option.key === value)
            // A value whose term is gone still has to be shown, not swallowed.
            ?? { key: value, label: value };
    }, [options, value]);

    const createTerm = useCallback(async (label: string) => {
        setCreating(true);
        setCreateError(undefined);
        try {
            const response = await Axios.post<{ key: string }>(
                `${Config.backend_uri}/vocabularies/${field.vocabulary}/terms`,
                { label },
            );
            await refetch();
            onChange(response.data.key, path);
        } catch (caught) {
            // Surfaced inline: the server's message (a retired term, a missing
            // permission) belongs to this input, not to a notification.
            const response = (caught as { response?: { data?: { errorText?: string; message?: string } } })?.response?.data;
            setCreateError(response?.errorText ?? response?.message ?? t("The value could not be added."));
        } finally {
            setCreating(false);
        }
    }, [field.vocabulary, refetch, onChange, path, t]);

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <HtmlComment text="Input Widget: FieldVocabularyDefault" />
            <Autocomplete<IOption, false, false, false>
                value={selected}
                options={options}
                loading={creating}
                disabled={updating && field.protected}
                onFocus={onFocus}
                onBlur={() => onBlur(value, path)}
                getOptionLabel={(option) => option.label}
                isOptionEqualToValue={(option, chosen) => option.key === chosen.key}
                onChange={(_event, chosen) => {
                    if (chosen?.create) return void createTerm(chosen.label);
                    setCreateError(undefined);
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
