import { getUntrackedObject } from "react-tracked";
import { ISchema } from "../../../../components/fields/ISchema";
import Form from "../../../../components/forms/Form";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";
import useConfiguration from "../../../../utils/useConfiguration";
import { useFormDesignerDispatch, useFormDesignerState } from "./FormDesignerContext"


export default function FormDesignerSidebarFormEdit() {
    const { formConfiguration } = useFormDesignerState();
    const dispatch = useFormDesignerDispatch();
    const {data: schemaLoaded } = useConfiguration<{schema: ISchema}>("/forms/schema");

    const form = getUntrackedObject(formConfiguration);
    if (!schemaLoaded) {
        return <LoadingConfiguration />
    }

    let schema = schemaLoaded.schema;
    delete schema._hid;
    delete schema.type;
    delete schema.layouts;



    return <>
        <Form
            hid={"formConfiguratonEdit"}
            values={form ? form : formConfiguration}
            key={"formConfigurationEdit"}
            name="formConfigurationEdit"
            schema={schemaLoaded.schema}
            onSubmit={async (values) => {
                dispatch({
                    type: "FORM_CONFIGURATION_SET",
                    formConfiguration: values,
                })
            }}
        />
    </>
    

}