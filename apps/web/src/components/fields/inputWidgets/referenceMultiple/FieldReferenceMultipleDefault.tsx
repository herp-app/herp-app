import type { FilterOptionsState } from '@mui/material';
import { CircularProgress, Text } from "herp-ui";
import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import type { ReferenceCandidate } from './referenceMultipleTargets';
import { TextField, InputAdornment, Chip } from '@mui/material';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getHid } from '../../../../utils/helper';
import { derivePopulatePaths } from '../../../../utils/referenceTemplate';
import { useReferenceLabeller, widgetLabelTemplate } from '../../../../utils/useReferenceLabel';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import { QUIET_FORBIDDEN } from '../../../../utils/quietStatuses';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import ReferenceTypeLabel from './ReferenceTypeLabel';
import useReferenceCandidates from './useReferenceCandidates';
import { groupCandidatesByType, referenceTypeOf, referenceTypes } from './referenceMultipleTargets';
import u from "../../../../ui/layout/utils.module.css";
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Default input widget of a reference-multiple field: picks ONE record of one of several
 * types (a `multiple` of it gives one picker per row). A field listing its `references` offers the
 * records of those types, grouped under their entity labels; a field listing none accepts a record
 * of any content entity and searches across all search-enabled entities as the user types. The
 * lists load when the picker opens; the current value is read by its id — quietly, as the editor
 * may not read the linked record (it then stays in place as "No access to this record.").
 * The records are named by the label override (`labelTemplate`), else by their own label (`_label`).
 * The override names only the records of the types it fits (useReferenceLabeller).
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */

interface IFieldReferenceMultipleDefaultConfiguration extends IValues {
    /** Label override with pills of the referenced record; empty shows the record's own label. */
    template?: string;
}

/** MUI's own option filter: matches the typed text against the option label. */
const filterByLabel = createFilterOptions<ReferenceCandidate>();

function FieldReferenceMultipleDefault(props: IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleDefaultConfiguration>>) {
    const t = useT();
    const { value, field, onChange, touched, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget } = props;
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = useState(false);
    const normalizedRef = useRef(false);
    // No `references`: any content entity, found by a cross-entity search.
    const types = useMemo(() => referenceTypes(field), [field]);

    // The label override names the records of the types it fits; the reference chains its pills
    // walk are populated.
    const labelTemplate = widgetLabelTemplate(widget);
    const labelOf = useReferenceLabeller(labelTemplate, types);
    const populate = useMemo(() => derivePopulatePaths(labelTemplate), [labelTemplate]);
    const anyType = types.length === 0;
    // Type labels (group headers, the chip in front of the value) only where types can differ.
    const showTypes = anyType || types.length > 1;

    // Search-as-you-type term; only typing sets it (see onInputChange).
    const [searchTerm, setSearchTerm] = useState("");
    const { candidates, loading: candidatesLoading, term: activeTerm } = useReferenceCandidates({
        types,
        anyType,
        term: searchTerm,
        labelTemplate,
        enabled: open,
    });

    // Normalize value to HID string (value can be a populated object or a string)
    const valueHid = value ? getHid(value) : undefined;

    // Normalize populated object to HID string on mount so validation doesn't fail
    useEffect(() => {
        if (!normalizedRef.current && value && typeof value === 'object') {
            normalizedRef.current = true;
            onChange(valueHid ?? null);
        }
    }, [value, valueHid, onChange]);

    // The option the user picked here: its label is known, so the value needs no read of its own.
    const [picked, setPicked] = useState<ReferenceCandidate | null>(null);
    const pickedIsValue = !!picked && picked.value === valueHid;

    // Any other value (stored, or set by a collaborator) is read by its id for its label. The link
    // may point at a record of an entity the editor cannot read: an expected answer (quiet 403, not
    // retried), shown in place.
    const { data: content, isFetching, error: contentError } = useContentById(
        valueHid && !pickedIsValue ? valueHid : undefined,
        populate.length > 0 ? { populate } : undefined,
        { meta: QUIET_FORBIDDEN.meta },
    );
    const referenceMissing = !pickedIsValue && isNotFoundError(contentError);
    const referenceForbidden = !pickedIsValue && contentError?.response?.status === 403;

    const selected = useMemo<ReferenceCandidate | null>(() => {
        if (!valueHid) return null;
        if (pickedIsValue) return picked;
        const listed = candidates.find(candidate => candidate.value === valueHid);
        if (listed) return listed;
        const type = referenceTypeOf(valueHid) ?? '';
        if (content && getHid(content) === valueHid) {
            const name = labelOf(content) || valueHid;
            return { value: valueHid, name: content.deleted ? `${t("deleted")}: ${name}` : name, type };
        }
        // The stored reference points to a record that no longer exists (404):
        // keep it displayable with a "not found" prefix instead of wiping it.
        if (referenceMissing && !touched) {
            return { value: valueHid, name: `${t("not found")}: ${valueHid}`, type };
        }
        // The editor may not read the linked record (403): the link stays and says so — an empty
        // input would look like an unset row and invite overwriting it.
        if (referenceForbidden) {
            return { value: valueHid, name: t("No access to this record."), type };
        }
        return null;
    }, [valueHid, pickedIsValue, picked, candidates, content, labelOf, referenceMissing, referenceForbidden, touched, t]);

    // The current value stays an option (MUI matches the value against the options), inside its
    // type's group.
    const options = useMemo(
        () => (selected ? groupCandidatesByType([...candidates, selected]) : candidates),
        [candidates, selected],
    );

    const filterOptions = (list: ReferenceCandidate[], state: FilterOptionsState<ReferenceCandidate>): ReferenceCandidate[] => {
        // The search already matched on the server, also outside the label: show its hits as
        // they are. Without a term there is nothing to show yet.
        if (anyType) return activeTerm ? list : [];
        return filterByLabel(list, state);
    };

    const loading = (open && candidatesLoading) || isFetching;

    // Adornments handling
    const { prefix, suffix } = useFieldAffixes(field);
    const adornments: { startAdornment?: React.ReactNode; endAdornment?: React.ReactNode } = {};
    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }
    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const noOptionsText = anyType && !activeTerm
        ? t("Type to search records…")
        : t("No $reference to select.", { "$reference": field.label });

    return (
        <FieldEditedUsersDefaultWrapper editors={editedUsers}>
            <Autocomplete
                id={getHid(field._hid)}
                open={open}
                openOnFocus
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
                value={selected}
                isOptionEqualToValue={(option, val) => option.value === val.value}
                getOptionLabel={(option) => option.name}
                filterOptions={filterOptions}
                groupBy={showTypes ? (option) => option.type : undefined}
                renderGroup={(params) => (
                    <li key={params.key}>
                        <Text className={`${u.px2} ${u.py05} ${u.block}`}
                            variant="label"
                            color="muted"
                        >
                            {params.group ? <ReferenceTypeLabel type={params.group} /> : null}
                        </Text>
                        <ul style={{ padding: 0 }}>{params.children}</ul>
                    </li>
                )}
                renderOption={(optionProps, option) => (
                    <Box component="li" {...optionProps} key={option.value}>
                        {option.name}
                    </Box>
                )}
                noOptionsText={noOptionsText}
                options={options}
                loading={loading}
                renderInput={(params) => (
                    <TextField
                        {...params}
                        label={t(field.label)}
                        placeholder={anyType && !selected ? t("Search records…") : undefined}
                        error={!!(errorShow && error)}
                        helperText={errorShow && error ? t(error) : referenceMissing ? t("The referenced record no longer exists.") : field.description ? t(field.description) : ""}
                        InputProps={{
                            ...params.InputProps,
                            ...adornments,
                            startAdornment: (showTypes && selected?.type) || adornments.startAdornment
                                ? (
                                    <React.Fragment>
                                        {adornments.startAdornment}
                                        {showTypes && selected?.type && (
                                            <Chip
                                                size="small"
                                                variant="outlined"
                                                label={<ReferenceTypeLabel type={selected.type} />}
                                                sx={{ ml: 0.5, height: 20, fontSize: '0.7rem' }}
                                            />
                                        )}
                                    </React.Fragment>
                                )
                                : undefined,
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
                        onBlur={() => onBlur(selected ? selected.value : null)}
                        onFocus={onFocus}
                        {...(overrideProps ? overrideProps : {})}
                    />
                )}
                onChange={(_e, newValue) => {
                    setPicked(newValue);
                    onBlur(newValue ? newValue.value : null);
                    onChange(newValue ? newValue.value : null);
                }}
                disabled={isFieldInputDisabled(field, formConfiguration)}
            />
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldReferenceMultipleDefault;
