import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IFilter, IValues } from 'herp-types';
import { TextField, InputAdornment, CircularProgress, Button, Typography } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useMemo } from 'react';
import useDataContextResolver from '../../../../app/dataContext/useDataContextResolver';
import { describeUnresolved } from '../../../../app/dataContext/unresolvedContext';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById, { isNotFoundError } from '../../../../utils/useContentById';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import getFetchPathById from '../../../../utils/getFetchPathById';
import { Query } from "mingo";
import { has } from 'lodash';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';
import type { ReferenceOption } from './referenceWidgetHelpers';
import { autoSearchLabelFields, buildReferenceSearchFilter, referenceOptionValue, withRawValueOption } from './referenceWidgetHelpers';

/**
 * @file Default input widget of a reference field: a select of the referenceable documents.
 */

export interface IFieldReferenceDefaultConfiguration extends IValues {
    labelField?: string;
    localFilter?: string;
}

function FieldReferenceDefault(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceDefaultConfiguration>>) {
    const t = useT();
    const {value, initialValue, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget } = props;
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = React.useState(false);
    const [showInvisible, setShowInvisible] = React.useState(false);
    // Search-as-you-type term. The option list is fetched capped (default
    // limit), so items beyond the cap are unreachable by client-side filtering
    // alone. We push a debounced term to the server as a `$regex` on the label
    // field(s) so any matching item is pulled in and becomes selectable.
    const [searchTerm, setSearchTerm] = React.useState("");
    const debouncedSearchTerm = useDebouncedValue(searchTerm.trim(), 300);
    const formActions = useFormActions();
    const {resolved: resolvedFilter, error: resolveError, unresolved: unresolvedFilter} = useDataContextResolver(field.reference?.filter ? JSON.parse(field.reference.filter) : undefined, {
       currentPosition: path,
    });
    // A filter pill without a value holds only its "Could not resolve …"
    // placeholder: like an `error:` pill it blocks the options request (and
    // the check of the selected value) until it resolves.
    const filterWaitsFor = describeUnresolved(unresolvedFilter);
    const filterBlocked = !!resolveError || filterWaitsFor.length > 0;
    const {resolved: resolvedLocalFilter, error: resolveLocalFilterError} = useDataContextResolver(widget?.configuration?.localFilter ? JSON.parse(widget?.configuration?.localFilter) : undefined, {
       currentPosition: path,
    });


    // `valueKey` switches the STORED value from the item's hid to the
    // referenced BC's `values[valueKey]` (e.g. the workflow bundle/entity
    // NAME bindings); display and selection still resolve through the BC.
    const valueKey = field.options?.valueKey;

    // Load the currently selected content on its own (independently of the
    // capped/searched options list) so the selection stays displayable and is
    // never dropped just because it sits outside the fetched page. Falls back to
    // the initial value; also surfaces deleted infos. Hid storage only:
    // valueKey-stored values are plain BC values the by-id endpoints cannot
    // resolve — their display resolves from the options list / raw value.
    const selectedContentHid = !valueKey && (value || initialValue) ? getHid(value || initialValue) : undefined;
    const {data: content, isFetching, error: contentError} = useContentById(selectedContentHid);
    const referenceMissing = isNotFoundError(contentError);

    // Where to load all options
    let contentUrl = field.reference?.type ? getFetchPathById(field.reference.type) : undefined;

    // try auto populate based on strings from labelField
    const populate: string[] = [];
    if (widget?.configuration?.labelField){
        for (const label of widget?.configuration?.labelField.split(",")) {
            if (!has(content, label)) {
                const populateToAdd = label.split(".").slice(0, -1).join(".").trim();
                if (populateToAdd) {
                    populate.push(populateToAdd);
                }
            }
        }
    }

    // Merge the reference filter with a server-side label search so typing
    // reaches items beyond the fetch cap (portable `$regex`/`$options` form —
    // see buildReferenceSearchFilter). Only direct (non-nested) label fields
    // are searchable server-side; nested/populated label paths stay on
    // client-side filtering of the capped list.
    //
    // Without a configured labelField (the common case: plain reference
    // fields never declare a fieldWidget) the search previously had NO field
    // to `$regex` on, so the term was dropped from the filter, the query key
    // never changed and the list was only ever fetched ONCE — typing could
    // not reach items beyond the first page. Derive the field(s) from the
    // loaded items instead: the same auto label keys getLabel displays.
    // Latched only while NO term is active, so a zero-hit search (empty page
    // → nothing derivable) cannot un-derive the field and oscillate between
    // searched and unsearched fetches.
    const configuredLabelField = widget?.configuration?.labelField;
    const [autoLabelField, setAutoLabelField] = React.useState<string | undefined>(undefined);
    const searchLabelField = configuredLabelField ?? autoLabelField;
    const requestFilter = useMemo<IFilter | undefined>(() => buildReferenceSearchFilter({
        base: resolvedFilter && !filterBlocked ? resolvedFilter as IFilter : undefined,
        term: debouncedSearchTerm,
        labelField: searchLabelField,
    }), [resolvedFilter, filterBlocked, debouncedSearchTerm, searchLabelField]);

    // Load options list — only once the picker opens (or a search term is
    // active). The selected value displays through its own by-id fetch above,
    // so a form with many reference fields no longer fires one list request
    // per field the moment its schema arrives.
    const optionsWanted = open || !!debouncedSearchTerm;
    const {data: optionsList, refetch: reloadReferenceList, isFetching: optionsFetching} = useContent(
        (!filterBlocked && contentUrl) ? contentUrl  : undefined,
        {
            filter: requestFilter,
            populate: populate.length > 0 ? populate : undefined,
        },
        { enabled: !!contentUrl && !filterBlocked && optionsWanted },
    );
    const loading = isFetching || optionsFetching;

    // Derive/refresh the auto search field from the unsearched option page
    // (see the requestFilter comment above for why it is latched).
    React.useEffect(() => {
        if (configuredLabelField || debouncedSearchTerm) {
            return;
        }
        const derived = autoSearchLabelFields(optionsList?.data);
        if (derived && derived !== autoLabelField) {
            setAutoLabelField(derived);
        }
    }, [configuredLabelField, debouncedSearchTerm, optionsList, autoLabelField]);

    // Transform optionList to options array
    const [fieldValue, options, hasInvisibleOptions] = useMemo(() => {
        const localFilterQuery = new Query(resolvedLocalFilter ? resolvedLocalFilter : {});
        let visibleOptions = 0;
        // map options list to ReferenceOption type
        let options: Array<ReferenceOption> = [];
        if (optionsList?.data) {
            options = optionsList.data.map((item) => {
                let name: string = getLabel(item, widget?.configuration?.labelField);

                let visible = true;
                if (widget?.configuration?.localFilter && !resolveLocalFilterError) {
                    visible = localFilterQuery.find([item]).count() > 0;
                    if (visible) {
                        visibleOptions++;
                    }
                }

                // The persisted option value: `values[valueKey]` when a
                // valueKey is configured (hid fallback), plain hid otherwise.
                return {name, value: referenceOptionValue(item, valueKey), key: getHid(item._hid), visible};
            });
        }

        // Keep the currently selected value present & displayable even when it
        // falls outside the fetched page (capped by the default limit or
        // narrowed by an active search term). Its content is loaded by id above,
        // independently of the list. A value whose content still satisfies the
        // reference filter is valid; deleted content is kept too (shown with a
        // "deleted" prefix).
        const referenceFilterQuery = new Query((!filterBlocked ? (resolvedFilter as IFilter | undefined)?.fields : undefined) ?? {});
        const selectedContentMatchesValue = !!(content && value && getHid(content) === value);
        const selectedValueValid = selectedContentMatchesValue &&
            (!!content!.deleted || referenceFilterQuery.find([content!]).count() > 0);

        if (selectedValueValid && !options.some(o => o.value === getHid(content!))) {
            let name: string = getLabel(content!, widget?.configuration?.labelField);
            if (content!.deleted) {
                name = t("deleted") + ": " + name;
            }
            options.push({name, value: getHid(content!._hid), key: getHid(content!._hid), visible: true});
        }

        // The stored reference points to a record that no longer exists (404):
        // keep it displayable with a "not found" prefix so the user sees what
        // was selected and can pick something else; never wipe it silently.
        if (referenceMissing && value && !valueKey) {
            const missingHid = getHid(value);
            if (missingHid && !options.some(o => o.value === missingHid)) {
                options.push({name: t("not found") + ": " + missingHid, value: missingHid, key: missingHid, visible: true});
            }
        }

        // valueKey mode: a stored value the loaded options do not contain
        // (legacy/unknown value, narrowed or still-loading list) stays
        // displayable as a raw synthetic option and is never wiped.
        options = withRawValueOption(options, value, valueKey);

        let fieldValue = null;
        if (value) {
            // In valueKey mode the stored value IS the option value (a plain
            // BC value like a name); getHid passes plain strings through, so
            // hid mode keeps its unwrapping.
            const storedValue = valueKey ? value : getHid(value);
            const foundOption = storedValue ? options.find(item => item.value === storedValue) : undefined;
            if (foundOption) {
                fieldValue = {name: foundOption.name, value: storedValue, key: storedValue, visible: true};
            } else if (!debouncedSearchTerm && selectedContentMatchesValue && !selectedValueValid) {
                // The value's own content loaded but no longer satisfies the
                // reference filter (e.g. a dependent filter changed) → clear it.
                // Deliberately narrow: never clear on missing/loading content or
                // while a search is only narrowing the visible options, so a valid
                // selection is never dropped. Never reached in valueKey mode
                // (no by-id content there — legacy values must survive).
                // Silent: no user emptied it, so a save does not send it as a clear (an
                // opened record must not lose a stored link without anyone touching it).
                setTimeout(() => {
                    formActions.setValue({ fieldPath: path, value: null, silent: true });
                }, 100);
            }
        }

        return [fieldValue, options, visibleOptions > 0];
    }, [content, referenceMissing, value, optionsList, widget?.configuration?.labelField, formActions, path, resolveLocalFilterError, resolvedLocalFilter, widget?.configuration?.localFilter, resolvedFilter, filterBlocked, debouncedSearchTerm, t, valueKey]);



    // LIsten to content update
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (updateEvent && updateEvent.payload?.content.startsWith(field.reference.type) && optionsList) {
            reloadReferenceList();
      }
    })

    // Adornments handling
    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};
    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }
    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    return <FieldEditedUsersDefaultWrapper editors={editedUsers}>
        <Autocomplete
            id={getHid(field._hid)}
            open={open}
            onOpen={() => {
                setOpen(true);
            }}
            onClose={() => {
                setOpen(false);
                // Drop the search term so the next open shows the full (capped)
                // list again; the selected value stays displayed via `value`.
                setSearchTerm("");
            }}
            onInputChange={(event, newInputValue, reason) => {
                // Only actual typing drives the server-side search. 'reset' fires
                // when a selection sets the input to its label, 'clear' on clear.
                if (reason === "input") {
                    setSearchTerm(newInputValue);
                } else if (reason === "clear") {
                    setSearchTerm("");
                }
            }}
            value={fieldValue}
            isOptionEqualToValue={(option, value) => {
                return option.value === value.value;
            }}
            getOptionLabel={(option) => option.name}
            renderOption={(props, option) => {
                return (
                  <Box 
                    component="li" 
                    {...props} 
                    key={option.value} 
                >
                    {option.name}
                  </Box>
                );
              }}
            noOptionsText={resolveError ? resolveError
                : filterWaitsFor.length > 0 ? t("The filter of this list uses $values, which has no value here.", {"$values": filterWaitsFor.join(", ")})
                : t("No $reference to select.", {"$reference": field.label})}
            options={showInvisible ? options : hasInvisibleOptions ? options.filter(o => o.visible) : options} 
            loading={loading}
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={t(field.label)}
                    error={errorShow && error ? true : false}
                    helperText={<>
                        {referenceMissing && <Typography component="span" variant="caption" color="warning.main" sx={{ display: "block" }}><T>The referenced record no longer exists.</T></Typography>}
                        {errorShow && error ? t(error) : field.description ? t(field.description) : ""} 
                        {hasInvisibleOptions && <Button variant='text' size='small' onClick={() => setShowInvisible(inv => !inv)}><T>{showInvisible ? "Show preselected options" : "Show all options"}</T></Button>}
                    </>}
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
                    required={field.optional ? false : true}
                    margin="normal"
                    style={{width: "100%"}}
                    fullWidth
                    onBlur={() => { onBlur(fieldValue ? (valueKey ? fieldValue.value : getHid(fieldValue.value)) : null); }}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
                )}
            // valueKey mode stores the option value as-is (the BC's
            // `values[valueKey]`, e.g. a name); hid mode keeps unwrapping
            // through getHid.
            onChange={(e, newValue) => { onBlur(newValue ? newValue.value : null); onChange(newValue ? (valueKey ? newValue.value : getHid(newValue.value)) : null); }}
            disabled={isFieldInputDisabled(field, formConfiguration)}
        />
    </FieldEditedUsersDefaultWrapper>
}

export default FieldReferenceDefault;