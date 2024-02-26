import { Box } from "@mui/material";
import { camelCase } from "lodash";
import { getUntrackedObject } from "react-tracked";
import { IField } from "../../../../components/fields/IFields";
import Form from "../../../../components/forms/Form";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext";

type Props = {
    
}

export default function FormDesignerSidebarFieldEdit(props: Props) {
    const {editFieldById, elements, fieldTypes} = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();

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

    return <Box>
        <Form
            hid={"fieldEdit"}
            values={values}
            key={fieldToEdit.configuration.name}
            name="fieldEdit"
            schema={schemaForForm}
            onSubmit={async (fieldConfiguration ) => {
                const config = fieldConfiguration as IField;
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

                dispatch({
                    type: "CLOSE_EDIT_FIELD",
                });
            }}
        />
    </Box>
}