import type { NodeProps } from 'reactflow';
import type { INodeData } from '../workflowInterfaces';
import ActionNode, { ActionNodePreview } from "./ActionNode";
import AddNode, { AddNodePreview } from "./AddNode";
import DefaultNode, { BasicNodePreview } from "./DefaultNode";
import TriggerNode, { TriggerNodePreview } from "./TriggerNode";
import DataNode, { DataNodePreview } from "./DataNode";
import MicroserviceNode, { MicroserviceNodePreview } from "./MicroserviceNode";
import UtilityNode, { UtilityNodePreview } from "./UtilityNode";
import OutputNode, { OutputNodePreview } from "./OutputNode";
import SelectNode, { SelectNodePreview } from "./SelectNode";

export enum NodeType {
    default = "default",
    add = "add", // Special one just for rendering the add node ux.
    select = "select", // Special one just for rendering the select node ux on blank workflows. 

    trigger = "trigger",
    action = "action",
    data = "data",
    microservice = "microservice",
    output = "output",
    utility = "utility",
}


const availableNodes: {[key in NodeType]: ({ data }: NodeProps<INodeData>) => React.ReactElement} = {
    default: DefaultNode,
    add: AddNode,
    select: SelectNode,

    trigger: TriggerNode,
    action: ActionNode,
    data: DataNode,
    microservice: MicroserviceNode,
    utility: UtilityNode,
    output: OutputNode,
}

const availableNodesPreview: {[key in NodeType]: ({ data, small }: {data: INodeData, small?: boolean}) => React.ReactElement} = {
    default: BasicNodePreview,
    add: AddNodePreview,
    select: SelectNodePreview,

    trigger: TriggerNodePreview,
    action: ActionNodePreview,
    data: DataNodePreview,
    microservice: MicroserviceNodePreview,
    utility: UtilityNodePreview,
    output: OutputNodePreview,
}

export {
    availableNodes,
    availableNodesPreview,
};