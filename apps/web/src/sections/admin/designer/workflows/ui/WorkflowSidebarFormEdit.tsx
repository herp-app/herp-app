import type { ISchema } from "herp-types";
import { useWorkflowConfiguration, useWorkflowDesignerActions } from "../WorkflowDesignerContext";
import useConfiguration from "../../../../../utils/useConfiguration";
import LoadingConfiguration from "../../../../../ui/loadingIndicators/LoadingConfiguration";
import Form from "../../../../../components/forms/Form";
import { useRef } from "react";

export default function WorkflowSidebarFormEdit() {
    const workflowConfiguration = useWorkflowConfiguration();
    const { setWorkflowConfiguration } = useWorkflowDesignerActions();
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

    const values = {_hid: "", ...workflowConfiguration};

    return <>
        <Form
            hid={"workflowConfigurationEdit"}
            key={"workflowConfigurationEdit"}
            name="workflowConfigurationEdit"
            schema={schemaLoaded.schema}
            values={values}
            onChange={(values) => {
                setWorkflowConfiguration(values);
            }}
            actionRef={formRef}
        />
    </>
}
