import { InputAdornment, FormControl, FormLabel, FormGroup, FormHelperText, Typography, CircularProgress, Button, Tooltip } from '@mui/material';
import { Box } from '@mui/system';
import React, { useEffect, useMemo } from 'react';
import { IValues } from '../../../../../app/IApp';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import T, { t } from '../../../../translation/Translation';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../../IFields';
import { IFieldReference } from '../../../types/IFieldReference';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import ReferenceSelectionModal from './ReferenceSelectionModal';
import FieldFocusingUsers from '../../../../forms/fieldsLayer/FieldFocusingUsers';
import { useWebSocket } from '../../../../../utils/useWebSocket';
import DisplayLoader from '../../../../displays/DisplayLoader';
import { getHid, getLabel } from '../../../../../utils/helper';
import useContentById from '../../../../../utils/useContentById';
import { has } from 'lodash';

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
    const {value, field, onChange, error, errorShow, onBlur, onFocus, focusingUsers, editedUsers, widget } = props;
    const [open, setOpen] = React.useState(false);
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
    useWebSocket<{id: string}>((updateEvent) => {
        if (updateEvent && updateEvent.id !== value) {
            return;
        }
        reloadOption();
    }, "content:update", "/events");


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
        <FormControl 
            component="fieldset" 
            id={field._hid.toString()}  
            error={errorShow && error ? true : false} 
            sx={{
                width: "100%",
                mt: 2,
                mb: 1,
            }}
            
        >
            <Box sx={{display: "flex", alignItems: "center"}}>
                <Box sx={{flexGrow: 1 }}>
                    <>
                    {!widget.configuration.hideLabel && <FormLabel component="legend" required={field.optional ? false : true}><T>{field.label}</T></FormLabel>}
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
        </FormControl>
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
        />
    </>
}

export default FieldReferenceViewForm;