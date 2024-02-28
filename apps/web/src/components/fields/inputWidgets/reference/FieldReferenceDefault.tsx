import { TextField, InputAdornment, CircularProgress, Button } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useMemo } from 'react';
import useDataContextResolver from '../../../../app/dataContext/useDataContextResolver';
import { IValues } from '../../../../app/IApp';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import { useWebSocket } from '../../../../utils/useWebSocket';
import { IFilter } from '../../../filter/IFilter';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useFormDispatch } from '../../../forms/formContext/FormContext';
import T, { t } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../IFields';
import { IFieldReference } from '../../types/IFieldReference';
import getFetchPathById from '../../../../utils/getFetchPathById';
import { Query } from "mingo";
import { has } from 'lodash';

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
    const {value, initialValue, field, onChange, touched, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget, updating } = props;
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = React.useState(false);
    const [showInvisible, setShowInvisible] = React.useState(false);
    const dispatch = useFormDispatch();
    const {resolved: resolvedFilter, error: resolveError} = useDataContextResolver(field.reference.filter ? JSON.parse(field.reference.filter) : undefined, {
       currentPosition: path,
    });
    const {resolved: resolvedLocalFilter, error: resolveLocalFilterError} = useDataContextResolver(widget?.configuration.localFilter ? JSON.parse(widget?.configuration.localFilter) : undefined, {
       currentPosition: path,
    });


    // Load the single content to display a readable label
    // We load initial content on its own to get deleted infos
    const {data: content, isFetching} = useContentById(initialValue ? getHid(initialValue) : undefined);

    // Where to load all options
    let contentUrl = getFetchPathById(field.reference.type);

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

    // Load options list
    const {data: optionsList, refetch: reloadReferenceList} = useContent(
        (!resolveError && contentUrl) ? contentUrl  : undefined,
        {
            filter: resolvedFilter && !resolveError ? resolvedFilter as IFilter : undefined,
            populate: populate.length > 0 ? populate : undefined,
        }
    );
    const loading = isFetching;

    // Transform optionList to options array
    const [fieldValue, options, hasInvisibleOptions] = useMemo(() => {
        const localFilterQuery = new Query(resolvedLocalFilter ? resolvedLocalFilter : {});
        let visibleOptions = 0;
        // map options list to ReferenceOption type
        let options: Array<ReferenceOption> = [];
        if (optionsList) {
            options = optionsList.data.map((item) => {
                let name: string = getLabel(item, widget?.configuration.labelField);

                let visible = true;
                if (widget?.configuration.localFilter && !resolveLocalFilterError) {
                    visible = localFilterQuery.find([item]).count() > 0;
                    if (visible) {
                        visibleOptions++;
                    }
                }

                return {name, value: item._hid.toString(), key: item._hid.toString(), visible};
            });
        }

        // add content when not in options but selected and initial value
        if (!touched && content && getHid(content) === value && initialValue === value  && options.length <= 0) {
            let name: string = getLabel(content, widget?.configuration.labelField);
            if (content.deleted) {
                name = t("deleted") + ": " + name;
            }
            options.push({name, value: content._hid.toString(), key: content._hid.toString(), visible: true});
        }



        let fieldValue = null;
        if (value) {
            const valueHid = getHid(value);
            if (options.length > 0 && valueHid) {
                const foundOption = options.find(item => item.value === valueHid);
                if (foundOption) {
                    fieldValue = {name: foundOption.name, value: valueHid, key: valueHid, visible: true};
                }

                if (!foundOption) {
                    setTimeout(() => {
                        dispatch({
                            type: "SET_VALUE", 
                            source: "local",
                            fieldPath: path, 
                            value: null,
                        });
                    }, 100);
                }
            }
        }

        return [fieldValue, options, visibleOptions > 0];
    }, [content, value, initialValue, optionsList, widget?.configuration.labelField, dispatch, touched, path, resolveLocalFilterError, resolvedLocalFilter, widget?.configuration.localFilter]);



    // LIsten to content update
    useWebSocket<{id: string}>((updateEvent) => {
        if (updateEvent && updateEvent.id.startsWith(field.reference.type) && optionsList) {
            reloadReferenceList();
      }
    }, "content:update", "/events");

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