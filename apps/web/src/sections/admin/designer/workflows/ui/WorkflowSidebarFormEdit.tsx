import { getUntrackedObject } from "react-tracked";
import { useWorkflowDesignerDispatch, useWorkflowDesignerState } from "../WorkflowDesignerContext";
import useConfiguration from "../../../../../utils/useConfiguration";
import { ISchema } from "../../../../../components/fields/ISchema";
import LoadingConfiguration from "../../../../../ui/loadingIndicators/LoadingConfiguration";
import Form from "../../../../../components/forms/Form";
import { useRef } from "react";

export default function WorkflowSidebarFormEdit() {
    const { workflowConfiguration } = useWorkflowDesignerState();
    const dispatch = useWorkflowDesignerDispatch();
    const {data: schemaLoaded } = useConfiguration<{schema: ISchema}>("/workflows/schema");
    const formRef = useRef(null);
    
    if (!schemaLoaded) {
        return <LoadingConfiguration />
    }

    let schema = schemaLoaded.schema;
    delete schema._hid;
    delete schema.type;
    delete schema.scope;
    delete schema.edges;

    const untrackedWorkflowConfiguration = getUntrackedObject(workflowConfiguration);
    const values = {_hid: "", ...untrackedWorkflowConfiguration ? untrackedWorkflowConfiguration : {}};

    return <>
        <Form
            hid={"workflowConfigurationEdit"}
            key={"workflowConfigurationEdit"}
            name="workflowConfigurationEdit"
            schema={schemaLoaded.schema}
            values={values}
            onChange={(values) => {
                dispatch({type: "SET_WORKFLOW_CONFIGURATION", configuration: values});  
            }}
            actionRef={formRef}
        />
    </>
    

}