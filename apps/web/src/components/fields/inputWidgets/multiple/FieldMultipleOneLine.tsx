import {  InputAdornment, Button, Grid, FormControl, FormLabel, FormGroup, FormHelperText, Box, Stack } from '@mui/material';
import React, { useState } from 'react';
import { ISchema } from '../../ISchema';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { useFormDispatch } from '../../../forms/formContext/FormContext';
import { FieldPath } from '../../../menus/IMenu';
import { IField, IFieldsInputWidgetProps, IFieldWidget } from "../../IFields";
import RemoveIcon from '@mui/icons-material/Remove';
import AddIcon from "@mui/icons-material/Add";
import T,  { t } from '../../../translation/Translation';
import { IFieldMultiple } from '../../types/IFieldMultiple';
import { useCallback } from 'react';
import { useMemo } from 'react';
import { getOverrides } from '../../FieldUtils';
import { IValues } from '../../../../app/IApp';
import { styled } from "@mui/material/styles";


const FieldBox = styled(Box)(({theme}) => ({
    backgroundColor: theme.palette.background.paper,
    paddingLeft: theme.spacing(2),
    paddingRight: theme.spacing(2),
    paddingBottom: theme.spacing(1),
    paddingTop: theme.spacing(1),
    marginBottom: theme.spacing(1),
    width: "100%",
    ".MuiFormControl-root": {
        marginTop: 0,
        marginBottom: 0,
    }
}));

const CustomIconButton = styled(Button)(({theme}) => ({
    minWidth: 0,
    padding: 0,
}));


interface IFieldMultipleOneLineConfiguration extends IValues {
    sortable?: boolean
}

export default function FieldMultipleOneLine (props: IFieldsInputWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleOneLineConfiguration>>) {
    const { field, path, value, schemaPath, error, errorShow, overrides } = props;
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const [multipleSchema, setMultipleSchema] = useState<ISchema>({});
    const setForm = useFormDispatch();
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const addElement = useCallback(() => {
            setForm({
                type: "ADD_VALUE_TO_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: [...path],
                 source: "local",
            });
    }, [schemaPath, path, setForm]);

    const removeElement = (path: FieldPath) => {
            setForm({
                type: "REMOVE_VALUE_FROM_MULTIPLE",
                 schemaPath: schemaPath,
                 fieldPath: path,
                 source: "local",
            });
    }


    React.useEffect(() => {
        // Prefill elements when minimum is set
        if (field?.options?.min && field.options.min > numberOfElements) {
            const differenceToFillWithElements =  field.options.min - numberOfElements;
            for (let i: number = 0; i < differenceToFillWithElements; i++) {
                addElement();
            }
        }
    }, [field.options?.min, numberOfElements, addElement]);

    const isItemRemovable = (index: number): boolean => {
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const isAddable = (): boolean => {
        if (field?.options?.max && field.options.max === numberOfElements) {
            return false;
        }
        return true;
    }

    React.useEffect(() => {
        let newMultipleSchema: ISchema = {}; 
        for (let index: number = 0; index < numberOfElements; index++) {
            newMultipleSchema[index.toString()] = field.items as IField;
        }
        setMultipleSchema(newMultipleSchema);
    }, [numberOfElements, field.items])


    return <FormControl 
            component="fieldset" 
            id={field._hid.toString()}  
            error={errorShow && error ? true : false} 
            sx={{
                width: "100%",
                mt: 2,
                mb: 1,
            }}
        >
        <FormLabel 
            component="legend" 
            required={field.optional ? false : true}
        >
            {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
        </FormLabel>
        <FormGroup aria-label="position" row>
            <FieldsLayer 
                schema={multipleSchema} 
                layoutElementId={field._hid} 
                path={path} 
                fieldWrapper={(props: {children: React.ReactElement, path: FieldPath}) => {
                    const {children, path} = props;
                    const index: number = Number(path[path.length - 1]);

                    return <FieldBox>
                        <Grid container sx={{alignItems: "center", flexWrap: "nowrap"}}>
                                <Grid item sx={{flexGrow: 1}}>
                                    {children}
                                </Grid>
                            
                                <Grid sx={{paddingLeft: 2}}>
                                    <Stack spacing={2} direction="row">

                                        {isAddable() && <CustomIconButton
                                            onClick={addElement}
                                            variant="outlined"
                                            size="small"
                                        >
                                            <AddIcon />
                                        </CustomIconButton>}

                                        {isItemRemovable(index) && <CustomIconButton
                                            data-testid="button-remove" 
                                            aria-label="Remove"
                                            onClick={() => { removeElement(path)}}
                                            variant="outlined"
                                            size="small"
                                        >
                                            <RemoveIcon />
                                        </CustomIconButton>}

                                    </Stack>
                                </Grid>
                                    
                        </Grid>
                    </FieldBox>
                }}
                overrides={overrides}    
            />
            {isAddable() && numberOfElements === 0 && <Button startIcon={<AddIcon />} onClick={addElement}><T replace={{"$item$": t(items.label)}}>Add a $item$</T></Button>}
            {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
            { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
            
            <FormHelperText>
                { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
            </FormHelperText>
        </FormGroup>
    </FormControl>;
}