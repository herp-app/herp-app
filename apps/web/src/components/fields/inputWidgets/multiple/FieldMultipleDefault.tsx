import {  InputAdornment, Button, Grid, IconButton, FormControl, FormLabel, FormGroup, FormHelperText } from '@mui/material';
import red from '@mui/material/colors/red';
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
import HtmlComment from '../../../../utils/HtmlComment';
import { Masonry } from '@mui/lab';

interface IFieldMultipleDefaultConfiguration extends IValues {
    hideLabel?: boolean;
    hideItemsLabel?: boolean;
    sortable?: boolean;
    columns?: number;
}

export default function FieldMultipleDefault (props: IFieldsInputWidgetProps<Array<unknown>, IFieldMultiple, IFieldWidget<IFieldMultipleDefaultConfiguration>>) {
    const { field, path, value, schemaPath, error, errorShow, overrides, widget } = props;
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const setForm = useFormDispatch();
    const overrideProps = getOverrides("TextField", overrides, path);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const columns = widget?.configuration?.columns ? widget.configuration.columns : 1;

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

    const multipleSchema = useMemo<ISchema>(() => {
        let newMultipleSchema: ISchema = {}; 
        for (let index: number = 0; index < numberOfElements; index++) {
            newMultipleSchema[index.toString()] = field.items as IField;
        }
        return newMultipleSchema;
    }, [numberOfElements, field.items]);

    const ListWrapper = useMemo(() => (props: {children: React.ReactElement}) => {
        return <Masonry columns={columns}>{props.children}</Masonry>
    }, [columns]);

    return <>
        <HtmlComment text="Input Widget: FieldMultipleDefault" />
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
            {!widget?.configuration.hideLabel && <FormLabel 
                component="legend" 
                required={field.optional ? false : true}
            >
                {overrideProps && overrideProps.hasOwnProperty("label") ? overrideProps.label : <T>{field.label}</T>}
            </FormLabel>}
            <FormGroup aria-label="position" row>
                    <FieldsLayer 
                        schema={multipleSchema} 
                        layoutElementId={field._hid} 
                        path={path} 
                        listWrapper={ListWrapper}
                        fieldWrapper={(props: {children: React.ReactElement, path: FieldPath}) => {
                            const {children, path} = props;
                            const index: number = Number(path[path.length - 1]);

                            return <Grid container>
                                        <HtmlComment text="Input Widget: FieldMultipleDefault FieldWrapper above" />

                                    <Grid item xs={12} sx={{
                                        position: "relative",
                                        "&:hover > button": {
                                            opacity: 1,
                                            transition: "opacity 300ms ease-in"
                                        }
                                    }}>
                                        {children}

                                        {isItemRemovable(index) && <IconButton 
                                            data-testid="button-remove" 
                                            aria-label="Remove"
                                            onClick={() => { removeElement(path)}}
                                            sx={{
                                                position: "absolute",
                                                fontSize: 2,
                                                width:  "25px",
                                                height: "25px",
                                                minHeight: "25px",
                                                minWidth: "25px",
                                                backgroundColor: red[700],
                                                color: "#fff",
                                                top: 0,
                                                right: 0,
                                                transform: `translate(12px, -12px)`,
                                                opacity: 0,
                                                transition: "opacity 300ms ease-out"
                                            }}
                                        >
                                            <RemoveIcon />
                                        </IconButton>}
                                    </Grid>
                                        
                            </Grid>
                        }}
                        overrides={overrides}    
                    />
                {isAddable() && <Button variant="outlined"  startIcon={<AddIcon />} onClick={addElement}><T replace={{"$item$": t(items.label)}}>Add a $item$</T></Button>}
                
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
                <FormHelperText>
                    { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                    { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
                </FormHelperText>
            </FormGroup>
        </FormControl>
    </>;
}