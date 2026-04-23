import type { Connection, Edge, EdgeChange, NodeChange } from 'reactflow';
import type { INodeData, IWorkflowConfiguration, INodeConfiguration } from './workflowInterfaces';
import type { IValues } from 'herp-types';
import React, { useContext, useEffect, useMemo, useRef } from 'react';
import { atom, useAtomValue, useSetAtom } from 'jotai';
import { addEdge, applyEdgeChanges, applyNodeChanges } from 'reactflow';
import { NodeType } from './nodes/NodeRegistry';
import { getSchemaValidation } from "../../../../components//forms/SchemaValidator";
import { useDataContextHid } from '../../../../app/dataContext/DataContext';
import { camelCase, omit } from 'lodash';

// ===== Node ID counter (module-level, persists across instances) =====

let nodeIdCounter: { [key: string]: number } = {};

const setNodeIdCounter = (name: string): void => {
    const [id, c] = name.split(/-(\d+)$/);
    const count = Number(c);
    if (!nodeIdCounter[id]) {
        nodeIdCounter[id] = count;
        return;
    }
    if (nodeIdCounter[id] < count) {
        nodeIdCounter[id] = count;
    }
};

const getNodeId = (name: string): string => {
    const id = camelCase(name);
    if (!nodeIdCounter[id]) {
        nodeIdCounter[id] = 0;
    }
    nodeIdCounter[id]++;
    return `${id}-${nodeIdCounter[id]}`;
};

// ===== Validation helper (mutates nodes in place) =====

const validateNodes = (nodes: INodeConfiguration[]): INodeConfiguration[] => {
    // Validate each touched node's configurationData + inputData
    for (let node of nodes) {
        if (!node.data.touched) continue;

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

        errorText = (errorText ? errorText + " incomplete " : "");
        if (errorText) {
            node.data.error = errorText;
        } else {
            delete node.data.error;
        }
    }
    return nodes;
};

/** Applies the "touched on deselect" transition and re-validates. */
const markDeselectedAsTouched = (prev: INodeConfiguration[], next: INodeConfiguration[]): INodeConfiguration[] => {
    const updated = next.map(n => ({ ...n, data: { ...n.data } }));
    for (const node of updated) {
        const currentNode = prev.find(p => p.id === node.id);
        if (currentNode && currentNode.selected && !node.selected) {
            node.data.touched = true;
        }
    }
    return validateNodes(updated);
};

// ===== Backend-push timer (module-level, 500ms debounce) =====

let backendUpdateTimeout: ReturnType<typeof setTimeout>;

const scheduleBackendPush = (_contextId: string) => {
    if (backendUpdateTimeout) clearTimeout(backendUpdateTimeout);
    backendUpdateTimeout = setTimeout(() => {
        if (!_contextId) return;
        // socketSend<WorkflowDesignerEventsClient["update"]>("update", "/workflowDesigner")({
        //     state: ...,
        //     contextId: _contextId,
        //     editorId: ...,
        // });
    }, 500);
};

// ===== Per-instance state atoms (keyed by instanceId) =====

const workflowNodesAtom = atom<Record<string, INodeConfiguration[]>>({});
workflowNodesAtom.debugLabel = 'WorkflowDesigner:nodes';

const workflowEdgesAtom = atom<Record<string, Edge[]>>({});
workflowEdgesAtom.debugLabel = 'WorkflowDesigner:edges';

const workflowAddNewNodeAtom = atom<Record<string, boolean>>({});
workflowAddNewNodeAtom.debugLabel = 'WorkflowDesigner:addNewNode';

const workflowConfigurationAtom = atom<Record<string, Partial<IWorkflowConfiguration>>>({});
workflowConfigurationAtom.debugLabel = 'WorkflowDesigner:configuration';

const workflowContextIdAtom = atom<Record<string, string>>({});
workflowContextIdAtom.debugLabel = 'WorkflowDesigner:contextId';

// ===== Action atoms (write-only, take instanceId as part of payload) =====

/** Stage a new-node placeholder at (toX, toY) connected from fromNodeId. */
const addNewNodeActionAtom = atom(null, (get, set, p: { instanceId: string; fromNodeId: string; toX: number; toY: number }) => {
    const allNodes = get(workflowNodesAtom);
    const allEdges = get(workflowEdgesAtom);
    const allUi = get(workflowAddNewNodeAtom);

    // remove any previous "new" placeholders
    const cleanedNodes = (allNodes[p.instanceId] ?? []).filter(n => n.id !== "new");
    const cleanedEdges = (allEdges[p.instanceId] ?? []).filter(n => n.id !== "new");

    const newPlaceholderNode: INodeConfiguration = {
        id: 'new',
        type: NodeType.add,
        position: { x: p.toX, y: p.toY },
        data: {
            nodeReference: { _hid: "new", type: "nodeTypeMeta", bundle: "system", name: "new", label: "Add Node", nodeType: NodeType.add },
        },
    };

    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: [...cleanedNodes, newPlaceholderNode] });
    set(workflowEdgesAtom, { ...allEdges, [p.instanceId]: [...cleanedEdges, { id: "new", source: p.fromNodeId, target: "new" }] });
    set(workflowAddNewNodeAtom, { ...allUi, [p.instanceId]: true });

    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Cancel the add-new-node staging. */
const closeAddNewNodeActionAtom = atom(null, (get, set, p: { instanceId: string }) => {
    const allNodes = get(workflowNodesAtom);
    const allEdges = get(workflowEdgesAtom);
    const allUi = get(workflowAddNewNodeAtom);

    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: (allNodes[p.instanceId] ?? []).filter(n => n.id !== "new") });
    set(workflowEdgesAtom, { ...allEdges, [p.instanceId]: (allEdges[p.instanceId] ?? []).filter(n => n.id !== "new") });
    set(workflowAddNewNodeAtom, { ...allUi, [p.instanceId]: false });

    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Replace a placeholder (or named node) with a real node of given type + data. */
const addNodeActionAtom = atom(null, (get, set, p: { instanceId: string; data: INodeData; replaceId?: string }) => {
    const allNodes = get(workflowNodesAtom);
    const allEdges = get(workflowEdgesAtom);
    const allUi = get(workflowAddNewNodeAtom);

    const replaceId = p.replaceId ?? "new";
    const type: NodeType = p.data.nodeReference.nodeType in NodeType ? p.data.nodeReference.nodeType as NodeType : NodeType.default;
    const nodeId = getNodeId(p.data.nodeReference.label);

    // clone nodes array; rename "new" (or replaceId) -> nodeId with new data
    const newNodes = (allNodes[p.instanceId] ?? []).map(n => {
        if (n.id === replaceId) {
            return { ...n, id: nodeId, type, data: p.data };
        }
        return n;
    });

    // clone edges; rename source/target references
    const newEdges = (allEdges[p.instanceId] ?? []).map(e => {
        if (e.target === replaceId) {
            return { ...e, target: nodeId, id: e.source + "-" + nodeId };
        }
        if (e.source === replaceId) {
            return { ...e, source: nodeId, id: nodeId + "-" + e.target };
        }
        return e;
    });

    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: newNodes });
    set(workflowEdgesAtom, { ...allEdges, [p.instanceId]: newEdges });
    set(workflowAddNewNodeAtom, { ...allUi, [p.instanceId]: false });

    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** ReactFlow node changes (drag, select, ...). Revalidates on deselect. */
const nodeChangeActionAtom = atom(null, (get, set, p: { instanceId: string; changes: NodeChange[] }) => {
    const allNodes = get(workflowNodesAtom);
    const prev = allNodes[p.instanceId] ?? [];
    const next = applyNodeChanges(p.changes, prev) as INodeConfiguration[];
    const validated = markDeselectedAsTouched(prev, next);

    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: validated });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** ReactFlow edge changes. */
const edgeChangeActionAtom = atom(null, (get, set, p: { instanceId: string; changes: EdgeChange[] }) => {
    const allEdges = get(workflowEdgesAtom);
    const next = applyEdgeChanges(p.changes, allEdges[p.instanceId] ?? []);
    set(workflowEdgesAtom, { ...allEdges, [p.instanceId]: next });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Add a new edge (connection made by the user). */
const connectActionAtom = atom(null, (get, set, p: { instanceId: string; connection: Connection }) => {
    const allEdges = get(workflowEdgesAtom);
    const next = addEdge(p.connection, allEdges[p.instanceId] ?? []);
    set(workflowEdgesAtom, { ...allEdges, [p.instanceId]: next });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Update a node's configurationData and re-validate. */
const setNodeConfigurationActionAtom = atom(null, (get, set, p: { instanceId: string; nodeId: string; configuration: IValues }) => {
    const allNodes = get(workflowNodesAtom);
    const prev = allNodes[p.instanceId] ?? [];
    const next = prev.map(node => {
        if (node.id !== p.nodeId) return node;
        return { ...node, data: { ...node.data, configurationData: p.configuration } };
    });
    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: validateNodes(next.map(n => ({ ...n, data: { ...n.data } }))) });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Update a node's inputData and re-validate. */
const setNodeInputsActionAtom = atom(null, (get, set, p: { instanceId: string; nodeId: string; inputs: IValues }) => {
    const allNodes = get(workflowNodesAtom);
    const prev = allNodes[p.instanceId] ?? [];
    const next = prev.map(node => {
        if (node.id !== p.nodeId) return node;
        return { ...node, data: { ...node.data, inputData: p.inputs } };
    });
    set(workflowNodesAtom, { ...allNodes, [p.instanceId]: validateNodes(next.map(n => ({ ...n, data: { ...n.data } }))) });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Replace the workflow-level configuration (name, label, etc.). */
const setWorkflowConfigurationActionAtom = atom(null, (get, set, p: { instanceId: string; configuration: Partial<IWorkflowConfiguration> }) => {
    const all = get(workflowConfigurationAtom);
    set(workflowConfigurationAtom, { ...all, [p.instanceId]: p.configuration });
    scheduleBackendPush(get(workflowContextIdAtom)[p.instanceId] ?? "");
});

/** Internal: sync contextId received from DataContext handshake. */
const setContextIdActionAtom = atom(null, (get, set, p: { instanceId: string; contextId: string }) => {
    const all = get(workflowContextIdAtom);
    set(workflowContextIdAtom, { ...all, [p.instanceId]: p.contextId });
});

// ===== React context for the active instance id =====

const WorkflowInstanceContext = React.createContext<string | null>(null);

function useActiveInstanceId(): string | null {
    return useContext(WorkflowInstanceContext);
}

// ===== Granular read hooks =====

export const useWorkflowNodes = (): INodeConfiguration[] => {
    const instanceId = useActiveInstanceId();
    const all = useAtomValue(workflowNodesAtom);
    return instanceId ? (all[instanceId] ?? []) : [];
};

export const useWorkflowEdges = (): Edge[] => {
    const instanceId = useActiveInstanceId();
    const all = useAtomValue(workflowEdgesAtom);
    return instanceId ? (all[instanceId] ?? []) : [];
};

export const useWorkflowAddNewNode = (): boolean => {
    const instanceId = useActiveInstanceId();
    const all = useAtomValue(workflowAddNewNodeAtom);
    return instanceId ? (all[instanceId] ?? false) : false;
};

export const useWorkflowConfiguration = (): Partial<IWorkflowConfiguration> => {
    const instanceId = useActiveInstanceId();
    const all = useAtomValue(workflowConfigurationAtom);
    return instanceId ? (all[instanceId] ?? {}) : {};
};

export const useWorkflowContextId = (): string => {
    const instanceId = useActiveInstanceId();
    const all = useAtomValue(workflowContextIdAtom);
    return instanceId ? (all[instanceId] ?? "") : "";
};

// ===== Action hooks (typed callbacks per action) =====

export interface WorkflowDesignerActions {
    addNewNode: (p: { fromNodeId: string; toX: number; toY: number }) => void;
    closeAddNewNode: () => void;
    addNode: (p: { data: INodeData; replaceId?: string }) => void;
    nodeChange: (changes: NodeChange[]) => void;
    edgeChange: (changes: EdgeChange[]) => void;
    connect: (connection: Connection) => void;
    setNodeConfiguration: (p: { nodeId: string; configuration: IValues }) => void;
    setNodeInputs: (p: { nodeId: string; inputs: IValues }) => void;
    setWorkflowConfiguration: (configuration: Partial<IWorkflowConfiguration>) => void;
}

export const useWorkflowDesignerActions = (): WorkflowDesignerActions => {
    const instanceId = useActiveInstanceId();

    const addNewNode = useSetAtom(addNewNodeActionAtom);
    const closeAddNewNode = useSetAtom(closeAddNewNodeActionAtom);
    const addNode = useSetAtom(addNodeActionAtom);
    const nodeChange = useSetAtom(nodeChangeActionAtom);
    const edgeChange = useSetAtom(edgeChangeActionAtom);
    const connect = useSetAtom(connectActionAtom);
    const setNodeConfiguration = useSetAtom(setNodeConfigurationActionAtom);
    const setNodeInputs = useSetAtom(setNodeInputsActionAtom);
    const setWorkflowConfiguration = useSetAtom(setWorkflowConfigurationActionAtom);

    return useMemo<WorkflowDesignerActions>(() => ({
        addNewNode: (p) => { if (instanceId) addNewNode({ instanceId, ...p }); },
        closeAddNewNode: () => { if (instanceId) closeAddNewNode({ instanceId }); },
        addNode: (p) => { if (instanceId) addNode({ instanceId, ...p }); },
        nodeChange: (changes) => { if (instanceId) nodeChange({ instanceId, changes }); },
        edgeChange: (changes) => { if (instanceId) edgeChange({ instanceId, changes }); },
        connect: (connection) => { if (instanceId) connect({ instanceId, connection }); },
        setNodeConfiguration: (p) => { if (instanceId) setNodeConfiguration({ instanceId, ...p }); },
        setNodeInputs: (p) => { if (instanceId) setNodeInputs({ instanceId, ...p }); },
        setWorkflowConfiguration: (configuration) => { if (instanceId) setWorkflowConfiguration({ instanceId, configuration }); },
    }), [instanceId, addNewNode, closeAddNewNode, addNode, nodeChange, edgeChange, connect, setNodeConfiguration, setNodeInputs, setWorkflowConfiguration]);
};

// ===== Provider =====

let instanceCounter = 0;

interface WorkflowDesignerProviderProps {
    nodes: INodeConfiguration[];
    edges: Edge[];
    workflowConfiguration?: IWorkflowConfiguration;
    children: React.ReactNode;
}

export function WorkflowDesignerProvider(props: WorkflowDesignerProviderProps) {
    const instanceId = useMemo(() => `wfd-${instanceCounter++}`, []); // eslint-disable-line react-hooks/exhaustive-deps
    return (
        <WorkflowInstanceContext.Provider value={instanceId}>
            <WorkflowDesignerInit instanceId={instanceId} {...props}>
                {props.children}
            </WorkflowDesignerInit>
        </WorkflowInstanceContext.Provider>
    );
}

function WorkflowDesignerInit(props: WorkflowDesignerProviderProps & { instanceId: string }) {
    const contextId = useDataContextHid();

    const setNodes = useSetAtom(workflowNodesAtom);
    const setEdges = useSetAtom(workflowEdgesAtom);
    const setAddNewNode = useSetAtom(workflowAddNewNodeAtom);
    const setConfiguration = useSetAtom(workflowConfigurationAtom);
    const setContextIdRegistry = useSetAtom(workflowContextIdAtom);
    const setContextIdAction = useSetAtom(setContextIdActionAtom);

    // Initialize synchronously on first render so children read the correct state from their first render
    const initializedRef = useRef(false);
    if (!initializedRef.current) {
        initializedRef.current = true;

        // Seed the global node-id counter with any existing node ids so new ones don't collide
        props.nodes.forEach(node => setNodeIdCounter(node.id));

        setNodes((all) => ({ ...all, [props.instanceId]: props.nodes }));
        setEdges((all) => ({ ...all, [props.instanceId]: props.edges }));
        setAddNewNode((all) => ({ ...all, [props.instanceId]: false }));
        setConfiguration((all) => ({
            ...all,
            [props.instanceId]: props.workflowConfiguration
                ? omit(props.workflowConfiguration, "edges", "nodes")
                : {},
        }));
        setContextIdRegistry((all) => ({ ...all, [props.instanceId]: "" }));
    }

    // Cleanup on unmount -- remove this instance from all keyed atoms
    useEffect(() => {
        const instanceId = props.instanceId;
        return () => {
            const remove = (setter: any) => setter((all: any) => {
                const { [instanceId]: _, ...rest } = all;
                return rest;
            });
            remove(setNodes);
            remove(setEdges);
            remove(setAddNewNode);
            remove(setConfiguration);
            remove(setContextIdRegistry);
        };
    }, [props.instanceId]); // eslint-disable-line react-hooks/exhaustive-deps

    // Sync contextId from DataContext (backend handshake takes time)
    useEffect(() => {
        setContextIdAction({ instanceId: props.instanceId, contextId: contextId.toString() });
    }, [contextId, props.instanceId, setContextIdAction]);

    return <>{props.children}</>;
}
