import type { IField, IValues } from "herp-types";
import type { FormActionRef } from "../../../../components/forms/FormAction";
import { Box, IconButton, Typography } from "@mui/material";
import CloseIcon from '@mui/icons-material/Close';
import { camelCase } from "lodash";
import { useRef } from "react";
import { getUntrackedObject } from "react-tracked";
import Form from "../../../../components/forms/Form";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";

type Props = {

}

export default function FormDesignerSidebarFieldEdit(props: Props) {
    const {editFieldById, elements, fieldTypes} = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const actionRef = useRef<FormActionRef>(null);

    const fieldToEdit = elements.find(element => element.id === editFieldById);
    if (!fieldToEdit) {
        return <>This field {editFieldById} is not in the elements list</>
    }

    const schemaLoaded = fieldTypes.find(fieldType => fieldType.fieldType === fieldToEdit.configuration.fieldType);

    if (!schemaLoaded) {
        return <>No schema was found for {editFieldById}</>
    }

    const untrackedSchema = getUntrackedObject(schemaLoaded.schema);
    let schema = untrackedSchema ? untrackedSchema : schemaLoaded.schema;

    const untrackedVales = getUntrackedObject(fieldToEdit.configuration);
    const values = untrackedVales ? untrackedVales : fieldToEdit.configuration;

    if (!schema) {
        return <>This field {editFieldById} is no schema to use</>
    }

    let schemaForForm = {...schema};
    delete schemaForForm._hid;
    delete schemaForForm.type;
    delete schemaForForm.name;
    delete schemaForForm.bundle;
    delete schemaForForm.fieldType;

    if (fieldToEdit.configuration.fieldType === "document") {
        delete schemaForForm.fields;
    }

    const handleChange = (changedValues: IValues) => {
        const config = changedValues as IField;
        dispatch({
            type: "ELEMENT_CONFIGURATION_UPDATE",
            id: fieldToEdit.id,
            configuration: {
                ...config,
                name: camelCase(config.label),
                fieldType: values.fieldType,
                bundle: values.bundle,
                type: "field",
            },
        });
    };

    return <Box>
        <Box display="flex" justifyContent="space-between" alignItems="center" sx={{mb: 1}}>
            <Typography variant="subtitle1">{fieldToEdit.configuration.label}</Typography>
            <IconButton size="small" onClick={() => dispatch({ type: "CLOSE_EDIT_FIELD" })}>
                <CloseIcon />
            </IconButton>
        </Box>
        <Form
            hid={"fieldEdit"}
            values={values}
            key={fieldToEdit.id}
            name="fieldEdit"
            schema={schemaForForm}
            actionRef={actionRef}
            onChange={handleChange}
        />
    </Box>
}