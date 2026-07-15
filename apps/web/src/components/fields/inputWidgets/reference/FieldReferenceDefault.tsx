import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IFilter, IFilterFields, IValues } from 'herp-types';
import { TextField, InputAdornment, CircularProgress, Button } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useMemo } from 'react';
import useDataContextResolver from '../../../../app/dataContext/useDataContextResolver';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import useDebouncedValue from '../../../../utils/useDebouncedValue';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormActions } from '../../../forms/formContext/FormContext';
import T, { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import getFetchPathById from '../../../../utils/getFetchPathById';
import { Query } from "mingo";
import { has } from 'lodash';
import useSystemEvents from '../../../../utils/socket/useSystemEvents';

interface IFieldReferenceDefaultConfiguration extends IValues {
    labelField?: string;
    localFilter?: string;
}

interface ReferenceOption {
    name: string;
    value: string;
    key?: string;
    visible?: boolean;
}

function FieldReferenceDefault(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceDefaultConfiguration>>) {
    const t = useT();
    const {value, initialValue, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget, updating } = props;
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
    const {resolved: resolvedFilter, error: resolveError} = useDataContextResolver(field.reference?.filter ? JSON.parse(field.reference.filter) : undefined, {
       currentPosition: path,
    });
    const {resolved: resolvedLocalFilter, error: resolveLocalFilterError} = useDataContextResolver(widget?.configuration?.localFilter ? JSON.parse(widget?.configuration?.localFilter) : undefined, {
       currentPosition: path,
    });


    // Load the currently selected content on its own (independently of the
    // capped/searched options list) so the selection stays displayable and is
    // never dropped just because it sits outside the fetched page. Falls back to
    // the initial value; also surfaces deleted infos.
    const {data: content, isFetching} = useContentById((value || initialValue) ? getHid(value || initialValue) : undefined);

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
    // reaches items beyond the fetch cap. Only direct (non-nested) label fields
    // are searchable server-side; nested/populated label paths cannot be matched
    // by a Mongo `$regex` and stay on client-side filtering of the capped list.
    const requestFilter = useMemo<IFilter | undefined>(() => {
        const base = resolvedFilter && !resolveError ? resolvedFilter as IFilter : undefined;
        if (!debouncedSearchTerm) {
            return base;
        }

        const labelFields = (widget?.configuration?.labelField ?? "")
            .split(",")
            .map(part => part.trim())
            .filter(part => part.length > 0 && !part.includes("."));
        if (labelFields.length === 0) {
            return base;
        }

        // Case-insensitive "contains" via the inline (?i) flag; escape regex
        // metacharacters so the raw input matches literally.
        const escaped = debouncedSearchTerm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const orBranches: IFilterFields[] = labelFields.map(labelField => ({ [labelField]: { $regex: `(?i)${escaped}` } }));

        const baseFields = base?.fields ?? {};
        const mergedFields: IFilterFields = Object.keys(baseFields).length > 0
            ? { $and: [baseFields, { $or: orBranches }] }
            : { $or: orBranches };

        return { ...(base ?? { _hid: "" }), fields: mergedFields };
    }, [resolvedFilter, resolveError, debouncedSearchTerm, widget?.configuration?.labelField]);

    // Load options list
    const {data: optionsList, refetch: reloadReferenceList, isFetching: optionsFetching} = useContent(
        (!resolveError && contentUrl) ? contentUrl  : undefined,
        {
            filter: requestFilter,
            populate: populate.length > 0 ? populate : undefined,
        }
    );
    const loading = isFetching || optionsFetching;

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

                return {name, value: item._hid.toString(), key: item._hid.toString(), visible};
            });
        }

        // Keep the currently selected value present & displayable even when it
        // falls outside the fetched page (capped by the default limit or
        // narrowed by an active search term). Its content is loaded by id above,
        // independently of the list. A value whose content still satisfies the
        // reference filter is valid; deleted content is kept too (shown with a
        // "deleted" prefix).
        const referenceFilterQuery = new Query((resolvedFilter as IFilter | undefined)?.fields ?? {});
        const selectedContentMatchesValue = !!(content && value && getHid(content) === value);
        const selectedValueValid = selectedContentMatchesValue &&
            (!!content!.deleted || referenceFilterQuery.find([content!]).count() > 0);

        if (selectedValueValid && !options.some(o => o.value === getHid(content!))) {
            let name: string = getLabel(content!, widget?.configuration?.labelField);
            if (content!.deleted) {
                name = t("deleted") + ": " + name;
            }
            options.push({name, value: content!._hid.toString(), key: content!._hid.toString(), visible: true});
        }

        let fieldValue = null;
        if (value) {
            const valueHid = getHid(value);
            const foundOption = valueHid ? options.find(item => item.value === valueHid) : undefined;
            if (foundOption) {
                fieldValue = {name: foundOption.name, value: valueHid, key: valueHid, visible: true};
            } else if (!debouncedSearchTerm && selectedContentMatchesValue && !selectedValueValid) {
                // The value's own content loaded but no longer satisfies the
                // reference filter (e.g. a dependent filter changed) → clear it.
                // Deliberately narrow: never clear on missing/loading content or
                // while a search is only narrowing the visible options, so a valid
                // selection is never dropped.
                setTimeout(() => {
                    formActions.setValue({ fieldPath: path, value: null });
                }, 100);
            }
        }

        return [fieldValue, options, visibleOptions > 0];
    }, [content, value, optionsList, widget?.configuration?.labelField, formActions, path, resolveLocalFilterError, resolvedLocalFilter, widget?.configuration?.localFilter, resolvedFilter, debouncedSearchTerm, t]);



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
            id={field._hid.toString()}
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
            noOptionsText={resolveError ? resolveError : t("No $reference to select.", {"$reference": field.label})}
            options={showInvisible ? options : hasInvisibleOptions ? options.filter(o => o.visible) : options} 
            loading={loading}
            renderInput={(params) => (
                <TextField
                    {...params}
                    label={t(field.label)}
                    error={errorShow && error ? true : false}
                    helperText={<>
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
                    onBlur={() => { onBlur(fieldValue ? getHid(fieldValue.value) : null); }}
                    onFocus={onFocus}
                    {...overrideProps ? overrideProps : {}}
                />
                )}
            onChange={(e, newValue) => { onBlur(newValue ? newValue.value : null); onChange(newValue ? getHid(newValue.value) : null); }} 
            disabled={((updating && field.protected) || !!field.options?.disabled) && formConfiguration.mode !== "search"}
        />
    </FieldEditedUsersDefaultWrapper>
}

export default FieldReferenceDefault;