import type { INodeConfiguration } from "../workflowInterfaces";
import type { FormActionRef } from "../../../../../components/forms/FormAction";
import { getUntrackedObject } from "react-tracked";
import Form from "../../../../../components/forms/Form";
import { useRef } from "react";
import LayoutFieldset from "../../../../../components/layout/components/LayoutFieldset";
import { useWorkflowDesignerDispatch } from "../WorkflowDesignerContext";
import { Typography } from "@mui/material";
import T from "../../../../../components/translation/Translation";

type WorkflowSidebarNodeEditProps = {
    node: INodeConfiguration;
};

export default function WorkflowSidebarNodeEdit(props: WorkflowSidebarNodeEditProps) {
    const {node} = props;
    const dispatch = useWorkflowDesignerDispatch();
    let schemaConfiguration = getUntrackedObject(node.data.nodeReference.configurationSchema);
    let schemaInputs = getUntrackedObject(node.data.inputSchema);
    const configurationActionRef = useRef<FormActionRef>(null);
    const inputsActionRef = useRef<FormActionRef>(null);

    const untrackedWorkflowConfiguration = getUntrackedObject(node.data.configurationData);
    const valuesConfiguration = {_hid: "", ...untrackedWorkflowConfiguration ? untrackedWorkflowConfiguration : {}};
    return <>
        <Typography variant="h4"><T>{node.data.nodeReference.label}</T></Typography>
        {schemaConfiguration &&<LayoutFieldset label="Configuration" _hid={"configuration"} errors={2}>
            <Form
                hid={"workflowNodeConfigurationEdit"}
                key={"workflowNodeConfigurationEdit"}
                name="workflowNodeConfigurationEdit"
                schema={schemaConfiguration}
                values={valuesConfiguration}
                onChange={(values) => {
                    dispatch({type: "SET_NODE_CONFIGURATION", configuration: values, nodeId: node.id});  
                }}
                actionRef={configurationActionRef}
                configuration={{
                    showErrors: node.data.touched,
                    validateOnLoad: node.data.touched,
                    allowDataInput: true,
                }}
            />
        </LayoutFieldset>}

        {schemaInputs && Object.keys(schemaInputs).length > 0 &&<LayoutFieldset label="Input" _hid={"input"} errors={1}>
            <Form
                hid={"workflowNodeConfigurationEdit"}
                key={JSON.stringify(schemaInputs)}
                name="workflowNodeConfigurationEdit"
                schema={schemaInputs}
                values={node.data.inputData}
                onChange={(values) => {
                    dispatch({type: "SET_NODE_INPUTS", inputs: values, nodeId: node.id});  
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