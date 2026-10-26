import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IFilter, IValues } from 'herp-types';
import { TextField, InputAdornment, CircularProgress, Typography } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useEffect, useMemo, useRef } from 'react';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import getFetchPathById from '../../../../utils/getFetchPathById';
import { buildReferenceSearchFilter, deriveTypeSearchLabelFields } from '../reference/referenceWidgetHelpers';

/**
 * @file Default input widget of a reference-multiple field: a select of documents of several types.
 */

interface IFieldReferenceMultipleDefaultConfiguration extends IValues {
    labelField?: string;
}

interface ReferenceOption {
    name: string;
    value: string;
    key: string;
    typeName: string;
}

// TODO: this should use entityAggregation feature in future
function useReferenceTypeContent(type: string | undefined, filter?: IFilter) {
    const contentUrl = type ? getFetchPathById(type) : undefined;
    return useContent(contentUrl, filter ? { filter } : undefined);
}

function FieldReferenceMultipleDefault(props: IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleDefaultConfiguration>>) {
    const t = useT();
    const { value, initialValue, field, onChange, touched, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget } = props;
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = React.useState(false);
    const normalizedRef = useRef(false);

    const references = (field as IFieldReferenceMultiple).references ?? [];

    // Search-as-you-type term. Each per-type option list is fetched capped
    // (default limit), so items beyond the cap are unreachable by client-side
    // filtering alone. The debounced term goes to the server as a `$regex` on
    // the label field(s) — resolved PER TARGET TYPE: the widget's configured
    // labelField wins; without one the field(s) are auto-derived from that
    // type's loaded items (the same auto label keys getLabel displays),
    // latched per type against zero-hit oscillation. The term changes the
    // query key, so react-query refetches each type's list.
    const [searchTerm, setSearchTerm] = React.useState("");
    const debouncedSearchTerm = useDebouncedValue(searchTerm.trim(), 300);
    const configuredLabelField = widget?.configuration?.labelField;
    const [autoLabelFields, setAutoLabelFields] = React.useState<Record<string, string>>({});
    const searchFilterFor = (type?: string): IFilter | undefined => type
        ? buildReferenceSearchFilter({
            term: debouncedSearchTerm,
            labelField: configuredLabelField ?? autoLabelFields[type],
        })
        : undefined;

    // Normalize value to HID string (value can be a populated object or a string)
    const valueHid = value ? getHid(value) : undefined;

    // Normalize populated object to HID string on mount so validation doesn't fail
    useEffect(() => {
        if (!normalizedRef.current && value && typeof value === 'object') {
            normalizedRef.current = true;
            onChange(valueHid ?? null);
        }
    }, [value, valueHid, onChange]);
    const initialValueHid = initialValue ? getHid(initialValue) : undefined;

    // Load the currently selected content to display a readable label
    const { data: content, isFetching, error: contentError } = useContentById(initialValueHid);
    const referenceMissing = isNotFoundError(contentError);

    // TODO: this should use entityAggregation feature in future
    // Fetch options from each configured reference type separately, each with
    // its own per-type search filter
    const ref0 = useReferenceTypeContent(references[0]?.type, searchFilterFor(references[0]?.type));
    const ref1 = useReferenceTypeContent(references[1]?.type, searchFilterFor(references[1]?.type));
    const ref2 = useReferenceTypeContent(references[2]?.type, searchFilterFor(references[2]?.type));
    const ref3 = useReferenceTypeContent(references[3]?.type, searchFilterFor(references[3]?.type));

    const refResults = useMemo(() => {
        const results: Array<{ type: string; data: IValues[] | undefined }> = [];
        if (references[0]) results.push({ type: references[0].type, data: ref0.data?.data });
        if (references[1]) results.push({ type: references[1].type, data: ref1.data?.data });
        if (references[2]) results.push({ type: references[2].type, data: ref2.data?.data });
        if (references[3]) results.push({ type: references[3].type, data: ref3.data?.data });
        return results;
    }, [references, ref0.data, ref1.data, ref2.data, ref3.data]);

    const allOptionsLoaded = refResults.every(ref => ref.data !== undefined);
    const loading = isFetching || !allOptionsLoaded;

    // Derive/refresh each type's auto search field from its unsearched option
    // page. Only while NO term is active, so a zero-hit search (empty page →
    // nothing derivable) cannot un-derive a type and oscillate its fetches;
    // deriveTypeSearchLabelFields returns the previous map unchanged when
    // nothing new is derivable, so the state latches without re-render loops.
    useEffect(() => {
        if (configuredLabelField || debouncedSearchTerm) {
            return;
        }
        setAutoLabelFields(prev => deriveTypeSearchLabelFields(prev, refResults));
    }, [configuredLabelField, debouncedSearchTerm, refResults]);

    // Build merged options from all reference types
    const [fieldValue, options] = useMemo(() => {
        const allOptions: ReferenceOption[] = [];

        for (const ref of refResults) {
            if (!ref.data) continue;
            for (const item of ref.data) {
                const name = getLabel(item, widget?.configuration?.labelField);
                allOptions.push({
                    name,
                    value: getHid(item._hid),
                    key: getHid(item._hid),
                    typeName: ref.type,
                });
            }
        }

        // Keep the currently selected value present & displayable even when it
        // falls outside the fetched pages (still loading, capped by the default
        // limit or narrowed by an active search term). Its content is loaded by
        // id above, independently of the lists.
        if (!touched && content && valueHid && getHid(content) === valueHid && !allOptions.some(option => option.value === valueHid)) {
            const name = getLabel(content, widget?.configuration?.labelField);
            allOptions.push({
                name: content.deleted ? `${t("deleted")}: ${name}` : name,
                value: getHid(content._hid),
                key: getHid(content._hid),
                typeName: '',
            });
        }

        // The stored reference points to a record that no longer exists (404):
        // keep it displayable with a "not found" prefix instead of wiping it.
        if (!touched && referenceMissing && valueHid && !allOptions.some(option => option.value === valueHid)) {
            allOptions.push({ name: `${t("not found")}: ${valueHid}`, value: valueHid, key: valueHid, typeName: '' });
        }

        let selectedValue: ReferenceOption | null = null;
        if (valueHid) {
            const foundOption = allOptions.find(item => item.value === valueHid);
            if (foundOption) {
                selectedValue = foundOption;
            }
        }

        return [selectedValue, allOptions];
    }, [content, referenceMissing, valueHid, refResults, widget?.configuration?.labelField, touched, t]);

    // Group options by type name
    const sortedOptions = useMemo(
        () => [...options].sort((a, b) => a.typeName.localeCompare(b.typeName)),
        [options],
    );

    // Adornments handling
    const adornments: { startAdornment?: React.ReactNode; endAdornment?: React.ReactNode } = {};
    if (field.options?.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }
    if (field.options?.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <Autocomplete
                id={getHid(field._hid)}
                open={open}
                onOpen={() => setOpen(true)}
                onClose={() => {
                    setOpen(false);
                    // Drop the search term so the next open shows the full
                    // (capped) lists again; the selection stays via `value`.
                    setSearchTerm("");
                }}
                onInputChange={(_event, newInputValue, reason) => {
                    // Only actual typing drives the server-side search. 'reset'
                    // fires when a selection sets the input to its label,
                    // 'clear' on clear.
                    if (reason === "input") {
                        setSearchTerm(newInputValue);
                    } else if (reason === "clear") {
                        setSearchTerm("");
                    }
                }}
                value={fieldValue}
                isOptionEqualToValue={(option, val) => option.value === val.value}
                getOptionLabel={(option) => option.name}
                groupBy={(option) => option.typeName}
                renderGroup={(params) => (
                    <li key={params.key}>
                        <Typography
                            variant="caption"
                            sx={{ px: 2, py: 0.5, color: 'text.secondary', fontWeight: 600, display: 'block' }}
                        >
                            {params.group}
                        </Typography>
                        <ul style={{ padding: 0 }}>{params.children}</ul>
                    </li>
                )}
                renderOption={(optionProps, option) => (
                    <Box component="li" {...optionProps} key={option.value}>
                        {option.name}
                    </Box>
                )}
                noOptionsText={t("No $reference to select.", { "$reference": field.label })}
                options={sortedOptions}
                loading={loading}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={t(field.label)}
                        error={!!(errorShow && error)}
                        helperText={errorShow && error ? t(error) : referenceMissing ? t("The referenced record no longer exists.") : field.description ? t(field.description) : ""}
                        InputProps={{
                            ...params.InputProps,
                            ...adornments,
                            endAdornment: (
                                <React.Fragment>
                                    <InputAdornment position="end">
                                        <FieldFocusingUsers focusing={focusingUsers} />
                                    </InputAdornment>
                                    {adornments.endAdornment}
                                    {loading ? <CircularProgress color="inherit" size={20} /> : null}
                                    {params.InputProps.endAdornment}
                                </React.Fragment>
                            ),
                        }}
                        required={!field.optional}
                        margin="normal"
                        style={{ width: "100%" }}
                        fullWidth
                        onBlur={() => onBlur(fieldValue ? getHid(fieldValue.value) : null)}
                        onFocus={onFocus}
                        {...(overrideProps ? overrideProps : {})}
                    />
                )}
                onChange={(_e, newValue) => {
                    onBlur(newValue ? newValue.value : null);
                    onChange(newValue ? getHid(newValue.value) : null);
                }}
                disabled={isFieldInputDisabled(field, formConfiguration)}
            />
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldReferenceMultipleDefault;
