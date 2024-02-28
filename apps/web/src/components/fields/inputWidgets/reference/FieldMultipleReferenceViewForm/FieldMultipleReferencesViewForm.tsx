import {  InputAdornment, Button, FormControl, FormLabel, FormGroup, FormHelperText, Box } from '@mui/material';
import { useState } from 'react';
import { useFormDispatch } from '../../../../forms/formContext/FormContext';
import { FieldPath } from '../../../../menus/IMenu';
import { IField, IFieldsInputWidgetProps, IFieldWidget } from "../../../IFields";
import AddIcon from "@mui/icons-material/Add";
import T,  { t } from '../../../../translation/Translation';
import { IFieldMultiple } from '../../../types/IFieldMultiple';
import { useCallback } from 'react';
import { useMemo } from 'react';
import { getOverrides } from '../../../FieldUtils';
import HtmlComment from '../../../../../utils/HtmlComment';
import FieldEditedUsers from '../../../../forms/fieldsLayer/FieldEditedUsers';
import FieldMultipleReferenceViewFormItem from './FieldMultipleReferenceViewFormItem';
import { IFieldReferenceViewFormConfiguration } from '../FieldReferenceViewForm/FieldReferenceViewForm';
import { IFieldReference } from '../../../types/IFieldReference';
import ReferenceSelectionModal from '../FieldReferenceViewForm/ReferenceSelectionModal';


export default function FieldMultipleReferencesViewForm (props: IFieldsInputWidgetProps<string[], IFieldMultiple, IFieldWidget<IFieldReferenceViewFormConfiguration>>) {
    const { field, path, value, schemaPath, error, errorShow, overrides, widget, editedUsers } = props;
    const items = field.items as IField;
    const numberOfElements = useMemo(() => value ? value.length : 0, [value]);
    const setForm = useFormDispatch();
    const overrideProps = getOverrides("TextField", overrides, path);
    const [open, setOpen] = useState(false);
    const [editHid, setEditHid] = useState<string | undefined>(undefined);

    let adornments: { startAdornment?: any, endAdornment?: any} = {};

    if (field.options && field.options.prefix) {
        adornments.startAdornment = <InputAdornment position="start">{field.options.prefix}</InputAdornment>;
    }

    if (field.options && field.options.suffix) {
        adornments.endAdornment = <InputAdornment position="end">{field.options.suffix}</InputAdornment>;
    }

    const addElement = useCallback((hidToAdd: string) => {
        setEditHid(undefined);
        if (value?.find(v => v === hidToAdd)) {
            return;
        }

        setForm({
            type: "ADD_VALUE_TO_MULTIPLE",
                schemaPath: schemaPath,
                fieldPath: [...path],
                source: "local",
                value: hidToAdd
        });
    }, [schemaPath, path, setForm, value]);

    const editElement = useCallback((hidToEdit: string) => {
        const index = value?.findIndex(v => v === editHid);
        if (index && index >= 0) {
            setEditHid(undefined);
            setForm({
                type: "SET_VALUE",
                fieldPath: [...path, index.toString()],
                source: "local",
                value: hidToEdit
            });
        }
    }, [path, setForm, value, editHid]);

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
                    <Box sx={{width: "100%"}}>
                        {value?.map((item, index) => (
                            <FieldMultipleReferenceViewFormItem
                                key={index}
                                hid={item}
                                widget={widget}
                                field={field.items as IFieldReference}
                                isRemovable={isItemRemovable(index)}
                                onEdit={(hid) => {
                                    setEditHid(hid);
                                    setOpen(true);
                                }}
                                onRemove={(hid) => {
                                    removeElement([...path, index.toString()]);
                                }}
                            />
                        ))}
                    </Box>

                {isAddable() && <Button 
                    startIcon={<AddIcon />} 
                    onClick={() => setOpen(true)}
                    variant="outlined" 
                >
                    <T replace={{"$item$": t(items.label)}}>Add a $item$</T>
                </Button>}
                
                {field.description && <FormHelperText><T>{field.description}</T></FormHelperText>}
                { errorShow && <FormHelperText>{error ? t(error, {"$min": field?.options?.min ? field.options.min : field.optional ? 0 : 1, "$max": field?.options?.max ? field.options.max : 9999999999}) : ""}</FormHelperText>}
                <FormHelperText>
                    { field?.options?.max && numberOfElements === field.options.max && <T replace={{"$max": field.options.max}}>You reached the maximum of $max entries</T>}
                    { field?.options?.max && numberOfElements < field.options.max && <T replace={{"$num": numberOfElements, "$max": field.options.max}}>$num of $max entries</T>}
                </FormHelperText>
            </FormGroup>
        </FormControl>
        <FieldEditedUsers editors={editedUsers} />
        <ReferenceSelectionModal
            open={open} 
            title={t(`Select a {{t(${field.label})}}`)}
            handleClose={() => {
                setOpen(false);
                setEditHid(undefined);
            }}
            configuration={widget.configuration}
            onChange={(val) => {
                //Add
                if (!editHid) {
                    addElement(val);
                }
                // edit
                if (editHid) {
                    editElement(val);
                }
                setOpen(false);
            }}
            value={editHid}
        />
    </>;
}