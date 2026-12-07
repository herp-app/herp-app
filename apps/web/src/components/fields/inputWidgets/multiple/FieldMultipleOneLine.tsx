import type { FieldPath, IField, IFieldMultiple, IFieldsInputWidgetProps, IFieldWidget, ISchema, IValues } from 'herp-types';
import { InputAdornment, Button, Grid, FormGroup, FormHelperText, Box, Stack } from '@mui/material';
import OutlinedFieldset from "../../../forms/fieldsLayer/OutlinedFieldset";

import React, { useState } from 'react';
import FieldsLayer from '../../../forms/fieldsLayer/FieldsLayer';
import { useFormActions } from '../../../forms/formContext/FormContext';
import RemoveIcon from '@mui/icons-material/Remove';
import AddIcon from "@mui/icons-material/Add";
import T,  { useT } from '../../../translation/Translation';
import { useCallback } from 'react';
import { useMemo } from 'react';
import { getOverrides, isFieldInputDisabled } from '../../FieldUtils';
import { styled } from "@mui/material/styles";
import { getHid } from '../../../../utils/helper';
import type { IFormOverrides } from '../../../forms/FormInterfaces';
import useFieldAffixes from '../../useFieldAffixes';

/**
 * @file Input widget of a multiple field that lays its items out in one line.
 * The prefix and suffix may hold context pills: useFieldAffixes resolves them.
 */


const FieldBox = styled(Box)(({theme}) => ({
    backgroundColor: theme.palette.background.paper,
    paddingLeft: theme.spacing(2),
    paddingRight: theme.spacing(2),
    paddingBottom: theme.spacing(1),
    paddingTop: theme.spacing(1),
    marginBottom: theme.spacing(1),
    width: "100%",
    // MUI item widgets drop their FormControl margins here; herp-ui ones get `margin: "none"`
    // through the items' overrides (itemOverrides). The reset goes once the sweep is done.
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
    const t = useT();
    const { field, path, value, schemaPath, error, errorShow, overrides, formConfiguration } = props;
    // A read-only list keeps its items; they are read-only themselves (FieldReadOnlyContext).
    const disabled = isFieldInputDisabled(field, formConfiguration);
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const [multipleSchema, setMultipleSchema] = useState<ISchema>({});
    const formActions = useFormActions();
    const overrideProps = getOverrides("TextField", overrides, path);
    // The items sit in a FieldBox row, which sets the spacing: no outer margin on their inputs.
    const itemOverrides = useMemo<IFormOverrides>(() => ({
        ...overrides,
        props: { ...overrides?.props, TextField: { ...overrides?.props?.TextField, margin: "none" } },
    }), [overrides]);

    const { prefix, suffix } = useFieldAffixes(field);
    let adornments: { startAdornment?: React.ReactNode, endAdornment?: React.ReactNode } = {};

    if (prefix) {
        adornments.startAdornment = <InputAdornment position="start">{prefix}</InputAdornment>;
    }

    if (suffix) {
        adornments.endAdornment = <InputAdornment position="end">{suffix}</InputAdornment>;
    }

    const addElement = useCallback(() => {
        formActions.addValueToMultiple({ schemaPath, fieldPath: [...path] });
    }, [schemaPath, path, formActions]);

    const removeElement = (path: FieldPath) => {
        formActions.removeValueFromMultiple({ schemaPath, fieldPath: path });
    };


    React.useEffect(() => {
        // Prefill elements when minimum is set (a read-only list stays as it is)
        if (!disabled && field?.options?.min && field.options.min > numberOfElements) {
            const differenceToFillWithElements =  field.options.min - numberOfElements;
            for (let i: number = 0; i < differenceToFillWithElements; i++) {
                addElement();
            }
        }
    }, [disabled, field.options?.min, numberOfElements, addElement]);

    const isItemRemovable = (index: number): boolean => {
        if (disabled) {
            return false;
        }
        if (field?.options?.min && index < field.options.min) {
            return false;
        }

        return true;
    }

    const isAddable = (): boolean => {
        if (disabled) {
            return false;
        }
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


    return <OutlinedFieldset variant="group"
            id={getHid(field._hid)}
            error={errorShow && error ? true : false}
            required={!field.optional}
            label={overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
        >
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
                overrides={itemOverrides}
            />
            {isAddable() && numberOfElements === 0 && <Button startIcon={<AddIcon />} onClick={addElement}><T replace={{"$item$": t(items.label)}}>Add a $item$</T></Button>}
            {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
            { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
            
            <FormHelperText>
                { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
            </FormHelperText>
        </FormGroup>
    </OutlinedFieldset>;
}