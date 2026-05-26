import type { IFieldReferenceMultiple, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { TextField, InputAdornment, CircularProgress, Typography } from '@mui/material';
import Autocomplete from '@mui/material/Autocomplete';
import { Box } from '@mui/system';
import React, { useEffect, useMemo, useRef } from 'react';
import { getHid, getLabel } from '../../../../utils/helper';
import useContent from '../../../../utils/useContent';
import useContentById from '../../../../utils/useContentById';
import FieldEditedUsersDefaultWrapper from '../../../forms/fieldsLayer/FieldEditedUsersDefault';
import FieldFocusingUsers from '../../../forms/fieldsLayer/FieldFocusingUsers';
import { useT } from '../../../translation/Translation';
import { getOverrides } from '../../FieldUtils';
import getFetchPathById from '../../../../utils/getFetchPathById';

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
function useReferenceTypeContent(type: string | undefined) {
    const contentUrl = type ? getFetchPathById(type) : undefined;
    return useContent(contentUrl);
}

function FieldReferenceMultipleDefault(props: IFieldsInputWidgetProps<string, IFieldReferenceMultiple, IFieldWidget<IFieldReferenceMultipleDefaultConfiguration>>) {
    const t = useT();
    const { value, initialValue, field, onChange, touched, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, overrides, path, formConfiguration, widget, updating } = props;
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = React.useState(false);
    const normalizedRef = useRef(false);

    const references = (field as IFieldReferenceMultiple).references ?? [];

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
    const { data: content, isFetching } = useContentById(initialValueHid);

    // TODO: this should use entityAggregation feature in future
    // Fetch options from each configured reference type separately
    const ref0 = useReferenceTypeContent(references[0]?.type);
    const ref1 = useReferenceTypeContent(references[1]?.type);
    const ref2 = useReferenceTypeContent(references[2]?.type);
    const ref3 = useReferenceTypeContent(references[3]?.type);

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

    // Build merged options from all reference types
    const [fieldValue, options] = useMemo(() => {
        const allOptions: ReferenceOption[] = [];

        for (const ref of refResults) {
            if (!ref.data) continue;
            for (const item of ref.data) {
                const name = getLabel(item, widget?.configuration?.labelField);
                allOptions.push({
                    name,
                    value: item._hid.toString(),
                    key: item._hid.toString(),
                    typeName: ref.type,
                });
            }
        }

        // Add current content as fallback while options are still loading
        if (!touched && content && valueHid && getHid(content) === valueHid && allOptions.length <= 0) {
            const name = getLabel(content, widget?.configuration?.labelField);
            allOptions.push({
                name: content.deleted ? `${t("deleted")}: ${name}` : name,
                value: content._hid.toString(),
                key: content._hid.toString(),
                typeName: '',
            });
        }

        let selectedValue: ReferenceOption | null = null;
        if (valueHid) {
            const foundOption = allOptions.find(item => item.value === valueHid);
            if (foundOption) {
                selectedValue = foundOption;
            }
        }

        return [selectedValue, allOptions];
    }, [content, valueHid, refResults, widget?.configuration?.labelField, touched]);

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
                id={field._hid.toString()}
                open={open}
                onOpen={() => setOpen(true)}
                onClose={() => setOpen(false)}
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
                        helperText={errorShow && error ? t(error) : field.description ? t(field.description) : ""}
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
                disabled={((updating && field.protected) || !!field.options?.disabled) && formConfiguration.mode !== "search"}
            />
        </FieldEditedUsersDefaultWrapper>
    );
}

export default FieldReferenceMultipleDefault;
