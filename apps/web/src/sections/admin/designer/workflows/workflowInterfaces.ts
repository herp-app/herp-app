import { Edge, Node } from "reactflow";
import { IValues } from "../../../../app/IApp";
import { ISchema } from "../../../../components/fields/ISchema";
import { NodeType } from "./nodes/NodeRegistry";

// Same as in Backend
export interface INodeTypeMeta extends IValues {
    _hid: string;
    type: 'nodeTypeMeta';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    icon?: string;
    nodeType: NodeType;
    configurationSchema?: ISchema;
    staticInputs?: ISchema;
    staticOutputs?: ISchema;
}


export interface INodeData {
    nodeReference: INodeTypeMeta
    configurationData?: IValues;
    inputData?: IValues;
    inputSchema?: ISchema;
    touched?: boolean;
    error?: string;
}

export interface IWorkflowConfiguration extends IValues {
    name: string;
    bundle: string;
    description?: string;
    timeout?: number;
    runAsUser?: string;
    scope?: Array<Node<INodeData, NodeType>>;
    edges?: Array<Edge>;
};

export interface IWorkflowBackend extends IWorkflowConfiguration {
    scope?: Array<{
        id: string;
        position: {
            x: number;
            y: number;
        };
        data: INodeData & {nodeReference: string};
    }>;
};

export type INodeConfiguration = Node<INodeData, NodeType>;