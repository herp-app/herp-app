import type { Connection, Edge, EdgeChange, NodeChange } from 'reactflow';
import type { INodeData, IWorkflowConfiguration, INodeConfiguration } from './workflowInterfaces';
import type { IValues } from 'herp-types';
import React, { useCallback, useEffect } from 'react';
import { createContainer } from 'react-tracked';
import {produce} from "immer";
import { untrackDeep } from '../../../../utils/helper';
import { addEdge, applyEdgeChanges, applyNodeChanges } from 'reactflow';
import { NodeType } from './nodes/NodeRegistry';
import { getSchemaValidation } from "../../../../components//forms/SchemaValidator";
import { useDataContext } from '../../../../app/dataContext/DataContext';
import { camelCase, omit } from 'lodash';

// // This type is shared with the client
// type  WorkflowDesignerEventsClient = {
//     update: {state: IWorkflowDesignerState; contextId: string; editorId: string;}
// };
    
// // This type is shared with the client
// type  WorkflowDesignerEventsServer = {
//     update: {state: IWorkflowDesignerState}
// };

interface IWorkflowDesignerState {
    nodes: INodeConfiguration[];
    edges: Edge[];
    addNewNode: boolean;
    workflowConfiguration: Partial<IWorkflowConfiguration>;
    contextId: string;
}

type WorkflowDesignerActionsInternal = {
    type: "INTERNAL_SET_STATE";
    state: IWorkflowDesignerState;
} | {
    type: "INTERNAL_SET_CONTEXT_ID";
    contextId: string;
}

// Some context actions not needed for collaboration
export type WorkflowDesignerActions = {
    type: "ADD_NEW_NODE";
    fromNodeId: string;
    toX: number;
    toY: number;
} | {
    type: "CLOSE_ADD_NEW_NODE";
} | {
    type: "ADD_NODE";
    data: INodeData;
    _hid: string;
    replaceId?: string;
} | {
    type: "NODE_CHANGE";
    nodes: NodeChange[];
} | {
    type: "EDGE_CHANGE";
    edges: EdgeChange[];
} | {
    type: "CONNECT";
    connection: Connection;
} | {
    type: "SET_NODE_CONFIGURATION";
    configuration: IValues;
    nodeId: string;
} | {
    type: "SET_NODE_INPUTS";
    inputs: IValues;
    nodeId: string;
} | {
    type: "SET_WORKFLOW_CONFIGURATION";
    configuration: Partial<IWorkflowConfiguration>;
};

let nodeIdCounter: {[key: string]: number} = {};
const setNodeIdCounter = (name: string):void => {
    const [id, c] = name.split(/-(\d+)$/);
    const count = Number(c);
    if (!nodeIdCounter[id]) {
        nodeIdCounter[id] = count;
        return;
    }
    if (nodeIdCounter[id] < count) {
        nodeIdCounter[id] = count;
    }
}
const getNodeId = (name: string): string => {
    const id = camelCase(name);
    if (!nodeIdCounter[id]) {
        nodeIdCounter[id] = 0;
    }
    nodeIdCounter[id]++;
    
    return `${id}-${nodeIdCounter[id]}`;
}


const validateNodeData = (draftState: IWorkflowDesignerState): IWorkflowDesignerState => {
    // Calculate touched to nodes and data validity
    for (let node of draftState.nodes) {
        if (node.data.touched) {
            let errorText = "";
             // check configuration
             if (node.data.nodeReference.configurationSchema) {
                const validator = getSchemaValidation(node.data.nodeReference.configurationSchema);
                try {
                    validator.validateSync(node.data.configurationData);
                    delete node.data.error;
                    node.data.touched = false;
                } catch (e) {
                    errorText = "Configuration";
                }
            } else {
                errorText = "Could not check if configuration is valid and complete";
            }

            // check input
             if (node.data.nodeReference.staticInputs) {
                const validator = getSchemaValidation(node.data.nodeReference.staticInputs);
                try {
                    validator.validateSync(node.data.inputData);
                } catch (e) {
                    errorText = (errorText ? errorText + " and " : "") + "Inputs";
                }
            } else {
                node.data.error = "Could not check if inputs are valid and complete";
            }

            errorText =  (errorText ? errorText + " incomplete " : "");

            if (errorText) {
                node.data.error = errorText;
            } else {
                delete node.data.error;
            }
        }
    }
    return draftState;
}

let backendUpdateTimeout: NodeJS.Timeout;

const reducer = (state: IWorkflowDesignerState , action: WorkflowDesignerActions | WorkflowDesignerActionsInternal) => {
    const newState = produce<IWorkflowDesignerState>(state, draftState=> {

        switch (action.type) {
            case "ADD_NEW_NODE":
                draftState.addNewNode = true;
                // remove other new ids
                draftState.nodes = state.nodes.filter(n => n.id !== "new");
                draftState.edges = state.edges.filter(n => n.id !== "new");
                // setup new node
                draftState.nodes.push({ 
                    id: 'new', 
                    type: NodeType.add, 
                    position: { x: action.toX, y: action.toY }, 
                    data: {
                        nodeReference: {_hid: "new", type: "nodeTypeMeta", bundle: "system", name: "new", label: "Add Node", nodeType: NodeType.add},
                    },
                });

                draftState.edges.push({
                    id: `new`,
                    source: action.fromNodeId,
                    target: "new",
                });
                break;
            case "CLOSE_ADD_NEW_NODE":
                draftState.addNewNode = false;
                draftState.nodes = state.nodes.filter(n => n.id !== "new");
                draftState.edges = state.edges.filter(n => n.id !== "new");
                break;
            case "ADD_NODE":
                const replaceId = action.replaceId ? action.replaceId : "new";
                draftState.addNewNode = false;
                const type: NodeType = action.data.nodeReference.nodeType in NodeType ? action.data.nodeReference.nodeType as NodeType : NodeType.default;
                let nodeId = getNodeId(action.data.nodeReference.label);
                // rename new to selected one
                const node = draftState.nodes.find(n => n.id === replaceId );
                if (node) {
                    node.data = action.data;
                    node.id = nodeId;
                    node.type = type;
                }

                // rename edge to selected one
                const edgeTarget = draftState.edges.find(n => n.target === replaceId );
                if (edgeTarget) {
                    edgeTarget.target = nodeId;
                    edgeTarget.id = edgeTarget.source + "-" + nodeId;
                }

                const edgeSource = draftState.edges.find(n => n.source === replaceId );
                if (edgeSource) {
                    edgeSource.source = nodeId;
                    edgeSource.id =  nodeId+ "-" + edgeSource.target;
                }

                break;
            case "NODE_CHANGE":
                draftState.nodes = applyNodeChanges(action.nodes, draftState.nodes) as INodeConfiguration[];
                break;
            case "EDGE_CHANGE":
                draftState.edges = applyEdgeChanges(action.edges, draftState.edges);
                break;
            case "CONNECT":
                draftState.edges = addEdge(action.connection, draftState.edges);
                break;
            case "SET_NODE_CONFIGURATION":
                let nodeToSetConfiguration = draftState.nodes.find(node => node.id === action.nodeId);
                if (nodeToSetConfiguration) {
                    nodeToSetConfiguration.data.configurationData = action.configuration;
                    validateNodeData(draftState);
                }
                break;
            case "SET_NODE_INPUTS":
                let nodeToSetInputs = draftState.nodes.find(node => node.id === action.nodeId);
                if (nodeToSetInputs) {
                    nodeToSetInputs.data.inputData = action.inputs;
                    validateNodeData(draftState);
                }
                break;
            case "SET_WORKFLOW_CONFIGURATION":
                draftState.workflowConfiguration = action.configuration;
                break;
            case "INTERNAL_SET_STATE":
                draftState.nodes = action.state.nodes;
                break;
            case "INTERNAL_SET_CONTEXT_ID":
                draftState.contextId= action.contextId
                break;
        }

        // Calculate touched to nodes and data validity
        for (let node of draftState.nodes) {
            const currentNode = state.nodes.find(n => n.id === node.id);
            if (currentNode && currentNode.selected && !node.selected) {
                node.data.touched = true;
                validateNodeData(draftState);
            }
        }
    });


    // send nodes to backend to go for backend data enhancement
    if (!action.type.startsWith("INTERNAL_")) {
        if (backendUpdateTimeout) {
            clearTimeout(backendUpdateTimeout);
        }
        backendUpdateTimeout = setTimeout(() => {
            if (!newState.contextId) {
                return;
            }
            // socketSend<WorkflowDesignerEventsClient["update"]>("update", "/workflowDesigner")({
            //     state: newState,
            //     contextId:  newState.contextId,
            //     editorId: newState.workflowConfiguration._hid?.toString() || "testId",
            // });
        }, 500);
    }
    return newState;
};



const {
    Provider: WorkflowDesignerProvider,
    useTrackedState: useWorkflowDesignerState,
    useUpdate: useDispatch,
} = createContainer<IWorkflowDesignerState, (action: WorkflowDesignerActions | WorkflowDesignerActionsInternal) => any, { 
    nodes: IWorkflowDesignerState["nodes"];
    edges: IWorkflowDesignerState["edges"];
    workflowConfiguration?: IWorkflowConfiguration;
}>((props) => {
    const { nodes, edges, workflowConfiguration } = props;

    const {_hid: contextId} = useDataContext();
    
    const initialState: IWorkflowDesignerState = {
        nodes,
        edges,
        addNewNode: false,
        workflowConfiguration: workflowConfiguration ? omit(workflowConfiguration, "edges", "nodes") : {},
        contextId: "",
    }

    nodes.forEach(node => {
        setNodeIdCounter(node.id);
    });

    const [state, dispatch] =  React.useReducer(reducer, initialState);

    // because it takes time to generate contextId => update state when received
    useEffect(() => {
        console.log("ContextID Change", contextId);
        dispatch({type: "INTERNAL_SET_CONTEXT_ID", contextId: contextId.toString()});
    }, [contextId])

    // Listen on socket update events from the server
    // useWebSocket<WorkflowDesignerEventsServer["update"]>((data) => {
    //     dispatch({type: "INTERNAL_SET_STATE", state: data.state});
    // }, "update", "/workflowDesigner");

    return [state, dispatch];
});

const useWorkflowDesignerDispatch = () => {
    const dispatch = useDispatch();
    return useCallback((action: WorkflowDesignerActions) => {
      const untrackedAction = untrackDeep(action);
      dispatch(untrackedAction);
    }, [dispatch]);
  };

export {
    WorkflowDesignerProvider,
    useWorkflowDesignerState,
    useWorkflowDesignerDispatch,
}