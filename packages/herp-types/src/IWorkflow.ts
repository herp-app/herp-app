import type { IValues } from "./general.js";
import type { ISchema } from "./types.js";


// WORKFLOWS
export interface IWorkflow extends IValues {
    type: 'workflow';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    timeout?: number;
    runAsUser?: string;
    scope: Array<any>;
}


export interface IWorkflowDesignerState {
    nodes: Array<INodeConfigurationWorkflowDesigner>;
    edges: Array<{
        id: string;
        source: string;
        target: string;
    }>;
    addNewNode: boolean;
    workflowConfiguration: Partial<IWorkflow>;
}


// This type is shared with the client
export type  WorkflowDesignerEventsClient = {
    update: {state: IWorkflowDesignerState; contextId: string; editorId: string;}
};
    

// This type is shared with the client
export type  WorkflowDesignerEventsServer = {
    update: {state: IWorkflowDesignerState}
};


// NODES

export type NodeMetaType = 'trigger' | 'action' | 'input' | 'output' | 'service' | 'utility';

export interface INodeTypeMeta extends IValues {
    _hid: string;
    type: 'nodeTypeMeta';
    bundle: string;
    name: string;
    label: string;
    description?: string;
    icon?: string;
    nodeType: NodeMetaType;
    configurationSchema?: ISchema;
    staticInputs?: ISchema;
    staticOutputs?: ISchema;
}

export interface INodeConfiguration<Cnf extends IValues = IValues, Inp extends IValues = IValues> extends IValues {
    id: string;
    positionAbsolute: {
        x: number;
        y: number;
    };
    type: NodeMetaType;
    data: {
        nodeReference: INodeTypeMeta;
        configurationData?: Cnf;
        inputData?: Inp;
    }
}


export interface INodeConfigurationWorkflowDesigner extends INodeConfiguration {
    data: {
        nodeReference: INodeTypeMeta;
        configurationData?: IValues;
        inputData?: IValues;
        inputSchema?: ISchema;
    }
}

