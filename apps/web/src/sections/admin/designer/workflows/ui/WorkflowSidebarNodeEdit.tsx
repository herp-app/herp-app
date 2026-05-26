import type { INodeConfiguration } from "../workflowInterfaces";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import Form from "../../../../../components/forms/Form";
import { useRef } from "react";
import LayoutFieldset from "../../../../../components/layout/components/LayoutFieldset";
import { useWorkflowDesignerActions } from "../WorkflowDesignerContext";
import { Typography } from "@mui/material";
import T from "../../../../../components/translation/Translation";

type WorkflowSidebarNodeEditProps = {
    node: INodeConfiguration;
};

export default function WorkflowSidebarNodeEdit(props: WorkflowSidebarNodeEditProps) {
    const {node} = props;
    const { setNodeConfiguration, setNodeInputs } = useWorkflowDesignerActions();
    const schemaConfiguration = node.data.nodeReference.configurationSchema;
    const schemaInputs = node.data.inputSchema;
    const configurationActionRef = useRef<FormActionRef>(null);
    const inputsActionRef = useRef<FormActionRef>(null);

    const valuesConfiguration = {_hid: "", ...node.data.configurationData};

    return <>
        <Typography variant="h4"><T>{node.data.nodeReference.label}</T></Typography>
        {schemaConfiguration && <LayoutFieldset label="Configuration" _hid={"configuration"} errors={2}>
            <Form
                hid={"workflowNodeConfigurationEdit"}
                key={"workflowNodeConfigurationEdit"}
                name="workflowNodeConfigurationEdit"
                schema={schemaConfiguration}
                values={valuesConfiguration}
                onChange={(values) => {
                    setNodeConfiguration({ nodeId: node.id, configuration: values });
                }}
                actionRef={configurationActionRef}
                configuration={{
                    showErrors: node.data.touched,
                    validateOnLoad: node.data.touched,
                    allowDataInput: true,
                }}
            />
        </LayoutFieldset>}

        {schemaInputs && Object.keys(schemaInputs).length > 0 && <LayoutFieldset label="Input" _hid={"input"} errors={1}>
            <Form
                hid={"workflowNodeConfigurationEdit"}
                key={JSON.stringify(schemaInputs)}
                name="workflowNodeConfigurationEdit"
                schema={schemaInputs}
                values={node.data.inputData}
                onChange={(values) => {
                    setNodeInputs({ nodeId: node.id, inputs: values });
                }}
                actionRef={inputsActionRef}
                configuration={{
                    allowDataInput: true,
                    showErrors: node.data.touched,
                    validateOnLoad: node.data.touched,
                }}
            />
        </LayoutFieldset>}
    </>
}
