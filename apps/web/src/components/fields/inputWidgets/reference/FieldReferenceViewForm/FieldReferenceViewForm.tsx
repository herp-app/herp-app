import type { IFieldReference, IFieldsInputWidgetProps, IFieldWidget, IValues } from 'herp-types';
import { InputAdornment, FormGroup, FormHelperText, Typography, CircularProgress, Button, Tooltip } from '@mui/material';
import OutlinedFieldset from "../../../../forms/fieldsLayer/OutlinedFieldset";

import { Box } from '@mui/system';
import React, { useEffect, useMemo } from 'react';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import T, { useT } from '../../../../translation/Translation';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import ReferenceSelectionModal from './ReferenceSelectionModal';
import FieldFocusingUsers from '../../../../forms/fieldsLayer/FieldFocusingUsers';
import DisplayLoader from '../../../../displays/DisplayLoader';
import { getHid, getLabel } from '../../../../../utils/helper';
import useContentById from '../../../../../utils/useContentById';
import { has } from 'lodash';
import useSystemEvents from '../../../../../utils/socket/useSystemEvents';
import useDataContextResolver from '../../../../../app/dataContext/useDataContextResolver';

export interface ReferenceOption {
    name: string;
    value: string;
    values?: IValues;
}

export interface IFieldReferenceViewFormConfiguration extends IValues {
    selectView?: string;
    createForm?: string;
    editForm?: string;
    labelField?: string;
    hideLabel?: boolean;
}

function FieldReferenceViewForm(props: IFieldsInputWidgetProps<string, IFieldReference, IFieldWidget<IFieldReferenceViewFormConfiguration>>) {
    const t = useT();
    const {value, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, widget, path } = props;
    const [open, setOpen] = React.useState(false);

    // The reference filter resolves HERE, not in the modal: the modal opens its
    // own data-context scope, and a relative path (e.g. `../product` on an
    // embedded position) needs this field's own position. The resolved filter
    // goes into the select view as an always-appended base filter; while it
    // cannot resolve (the pill's `error:` case, e.g. no product picked yet) the
    // list is BLOCKED instead of silently unfiltered.
    const {resolved: resolvedReferenceFilter, error: referenceFilterError} = useDataContextResolver(
        field.reference?.filter ? JSON.parse(field.reference.filter) : undefined,
        { currentPosition: path },
    );
    const [populate, setPopulate] = React.useState<string[]>([]);
    const {data: loadedOption, refetch: reloadOption, isLoading} = useContentById(value ? value : undefined, {populate});
    const fieldValue: ReferenceOption | null = useMemo(() => loadedOption ? {
        name: getLabel(loadedOption, widget.configuration.labelField), 
        value: getHid(loadedOption), 
        values: loadedOption
    } : null, [loadedOption, widget.configuration.labelField]);

    // try auto populate based on strings from labelField
    if (widget?.configuration?.labelField){
        for (const label of widget?.configuration?.labelField.split(",")) {
            if (!has(loadedOption, label)) {
                const populateToAdd = label.split(".").slice(0, -1).join(".").trim();
                if (populateToAdd && !populate.includes(populateToAdd)) {
                    setPopulate(populate => ([...populate, populateToAdd]));
                }
            }
        }
    }

    // When value changes reload
    useEffect(() => {
        if (fieldValue && fieldValue.value === value) {
            return;
        }
        reloadOption();
    }, [value, reloadOption, fieldValue]);

    // When content updates then reload new values
    useSystemEvents(["content"], ["update"], (updateEvent) => {
        if (updateEvent && updateEvent.payload?.content !== value) {
            return;
        }
        reloadOption();
    });


    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    if (!widget?.configuration) {
        return <>Widget configuration is missing</>
    }

    return <>
        <OutlinedFieldset
            id={field._hid.toString()}
            error={errorShow && error ? true : false}
            required={!field.optional}
            label={!widget.configuration.hideLabel ? <T>{field.label}</T> : undefined}
        >
            <Box sx={{display: "flex", alignItems: "center"}}>
                <Box sx={{flexGrow: 1 }}>
                    <>
                    { field.defaultInputWidget?.configuration.display &&  fieldValue?.values && <DisplayLoader displayId={ field.defaultInputWidget.configuration.display as string} values={fieldValue.values} />}
                    {!field.defaultInputWidget?.configuration.display && <Typography>{fieldValue?.name}</Typography>}
                    </>
                </Box>
                {isLoading && value ? <CircularProgress color="inherit" size={20} /> : null}
                <FieldFocusingUsers focusing={focusingUsers} />

                {value && <Box>
                    <Tooltip title={t("Change Selection of %title%", {"%title%": t(field.label)})}>
                        <Button 
                            variant="outlined" 
                            size="small"
                            onClick={() => {setOpen(true); onFocus();}}
                        >
                            <EditIcon />
                        </Button>
                    </Tooltip>    
                </Box>}
            </Box>

            {!value && <Box>    
                <Button 
                    variant="outlined" 
                    size="small"
                    onClick={() => {setOpen(true); onFocus();}}
                >
                    <AddIcon /><T replace={{"%title%": t(field.label)}}>Select %title%</T>    
                </Button>
            </Box>}
            <FormGroup aria-label="position" row>
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? <T>{error}</T> : ""}</FormHelperText>}
            </FormGroup>
        </OutlinedFieldset>
        <FieldEditedUsers editors={editedUsers} />
        <ReferenceSelectionModal
            open={open}
            title={t(`Select a {{t(${field.label})}}`)}
            handleClose={() => {
                setOpen(false);
                onBlur(value);
            }}
            configuration={widget.configuration}
            onChange={(val) => {
                setOpen(false);
                onBlur(val ? val : null);
                onChange(val);
            }}
            value={value ? value : undefined}
            referenceFilter={field.reference?.filter && !referenceFilterError ? resolvedReferenceFilter : undefined}
            referenceFilterError={referenceFilterError}
        />
    </>
}

export default FieldReferenceViewForm;