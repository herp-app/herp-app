import { FormControl, FormLabel, FormGroup, FormHelperText, CircularProgress, Button } from '@mui/material';
import { Box } from '@mui/system';
import axios from 'axios';
import { useState } from 'react';
import { IValues } from '../../../../../app/IApp';
import T, { t } from '../../../../translation/Translation';
import { IFieldsInputWidgetProps, IFieldWidget } from '../../../IFields';
import { IFieldReferenceBackwards } from '../../../types/IFieldReferenceBackwards';
import AddIcon from "@mui/icons-material/Add";
import ReferenceBackwardsSelectionModal from './ReferenceBackwardsSelectionModal';
import { useWebSocket } from '../../../../../utils/useWebSocket';
import { getHid, getLabel, isOfType } from '../../../../../utils/helper';
import { useFormState } from '../../../../forms/formContext/FormContext';
import useContent from '../../../../../utils/useContent';
import { IFieldMultiple } from '../../../types/IFieldMultiple';
import ReferenceBackwardsItem from './ReferenceBackwardsItem';
import Config from '../../../../../Config';
import { useNotificationDispatch } from '../../../../notifications/NotificationContext';
import HtmlComment from '../../../../../utils/HtmlComment';



export interface IReferenceBackwardsItem {
    name: string;
    value: string;
    values?: IValues;
}

export interface IFieldReferenceBackwardsViewFormConfiguration extends IValues {
    selectView?: string;
    createForm?: string;
    editForm?: string;
    labelField?: string;
    hideLabel?: boolean;
}

function FieldReferenceBackwardsViewForm(props: IFieldsInputWidgetProps<string | Array<string>, IFieldReferenceBackwards | IFieldMultiple<IFieldReferenceBackwards>, IFieldWidget<IFieldReferenceBackwardsViewFormConfiguration>>) {
    const {field, error, errorShow, widget } = props;
    const [open, setOpen] = useState(false);
    const notify = useNotificationDispatch();
    const {initialValues, formConfiguration } = useFormState();
    const hid = initialValues._hid;
    const multipleField = isOfType<IFieldMultiple>(field, "items") ? field : undefined;
    const referenceField = isOfType<IFieldMultiple>(field, "items") ? field.items : field;
    
    const [, bundle, entity] = referenceField.reference.type.split("__");
    const {data: values, refetch: reloadValues, isLoading} = useContent(
        hid ? `/content/${bundle}/${entity}` : undefined,
        {
            filter: {
                [referenceField.reference.fieldKey]: {
                    $in: [hid]
                },
            }
        }
    );

    // Reload the values when items updated to keep the list up to date
    useWebSocket<{id: string}>((updateEvent) => {
        if (updateEvent?.id.startsWith(referenceField.reference.type)) {
            reloadValues();
        }
    }, "content:update", "/events");
    
    const isAddable = (): boolean => {
        if (multipleField?.options?.max && multipleField.options.max === values?.length) {
            return false;
        }
        if (!multipleField && values && values?.length > 0) {
            return false;
        }

        return true;
    }

    /**
     * Adds the id of this content to the selected hid.
     * @param contentHid 
     */
    const saveContent = async (contentHid: string, mode: "add" | "remove" = "add") => {
        const fieldKey = referenceField.reference.fieldKey;
        const [, bundle, entity] = referenceField.reference.type.split("__");
        
        try {
            const existingContent = await axios.get<IValues>(`${Config.backend_uri}/content/${bundle}/${entity}/${contentHid}`);
            let value: unknown = multipleField ? [] : undefined;

            if(existingContent.data[fieldKey]) {
                value = existingContent.data[fieldKey];
            }

            if (mode === "add") {
                if (Array.isArray(value)) {
                    value = [...value, hid];
                }
    
                if (!Array.isArray(value)) {
                    value = hid;
                }
            }

            if (mode === "remove") {
                if (Array.isArray(value)) {
                    value = value.filter(item => item !== hid);
                }
    
                if (!Array.isArray(value)) {
                    value = undefined;
                }
            }

            let toSave = {
                [referenceField.reference.fieldKey]: value,
            }
            
            const result = await axios.put(`${Config.backend_uri}/content/${bundle}/${entity}/${contentHid}`, toSave);

            notify({type: "NEW", notification: {
                title: mode === "add" ? "Add Reference" : "Remove Reference",
                message: mode === "add" ? `Added reference to ${getLabel(result.data)}` : `Removed reference from ${getLabel(result.data)}`,
            }});

        } catch (e: any) {
            notify({type: "NEW", notification: {
                severity: "error",
                title: `Could not save reference`,
                message: e.message,
            }});
        }
    }
    
    if (!(formConfiguration && formConfiguration.mode === "edit")) {
        return <T>Save this Form first to add references here.</T>
    }

    return <div>
        <HtmlComment text="Input Widget: FieldReferenceBackwardsViewForm" />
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
                        {!(widget && widget.configuration.hideLabel) && <FormLabel component="legend" required={field.optional ? false : true}><T>{field.label}</T></FormLabel>}

                        {values?.data.map(item => <ReferenceBackwardsItem
                            key={getHid(item)} 
                            item={{
                                name: getLabel(item, widget ? widget.configuration.labelField : undefined),
                                value: getHid(item), 
                                values: item,
                            }}
                            field={referenceField}
                            widget={widget}
                            onRemove={(id) => {
                                saveContent(id, "remove");
                            }}
                        />)}
                    </>
                </Box>
                {isLoading ? <CircularProgress color="inherit" size={20} /> : null}
            </Box>
            <FormGroup aria-label="position" row>
                {isAddable() && <Button
                    variant="outlined" 
                    startIcon={<AddIcon />}
                    onClick={()=> setOpen(true)}
                >
                    <T replace={{"$item$": t(field.label)}}>Add a $item$</T>
                </Button>}
                { errorShow && <FormHelperText>{error ? <T>{error}</T> : ""}</FormHelperText>}
            </FormGroup>
        </FormControl>

        <ReferenceBackwardsSelectionModal 
            open={open} 
            title={`Select a ${field.label}`}
            handleClose={() => {
                setOpen(false);
            }}
            configuration={widget ? widget.configuration : {_hid: ""}}
            onSelect={async (val) => {
                await saveContent(val);
                setOpen(false);
                reloadValues();
            }}
            referenceBackwardsField={referenceField}
        />
    </div>

}

export default FieldReferenceBackwardsViewForm;