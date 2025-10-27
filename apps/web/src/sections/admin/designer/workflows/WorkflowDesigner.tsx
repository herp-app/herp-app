import type {OnNodesChange, OnEdgesChange, OnConnect, OnConnectEnd } from 'reactflow';
import type { IConnectionLineNewNode } from "./ui/ConnectionLine";
import type { IWorkflowBackend, IWorkflowConfiguration } from "./workflowInterfaces";
import { Box, Button, styled } from "@mui/material";
import Section from "../../../../ui/section/Section";
import SectionContent from "../../../../ui/section/SectionContent";
import SectionHeader from "../../../../ui/section/SectionHeader";
import T, { t } from "../../../../components/translation/Translation";
import ReactFlow, { Background, Controls } from 'reactflow';
import 'reactflow/dist/style.css';
import './reactflow.css';
import { useCallback, useEffect, useMemo, useRef } from "react";
import ConnectionLine from "./ui/ConnectionLine";
import EdgeLine from "./ui/EdgeLine";
import SidebarRight from "../../../../ui/SidebarRight";
import WorkflowDesignerSidebar from "./WorkflowDesignerSidebar";
import { WorkflowDesignerProvider, useWorkflowDesignerDispatch, useWorkflowDesignerState } from "./WorkflowDesignerContext";
import { NodeType, availableNodes } from "./nodes/NodeRegistry";
import generateTemporaryHid from "../../../../utils/generateTemporaryHid";
import { DataContextProvider, useDataContentDispatch, useDataContextById } from "../../../../app/dataContext/DataContext";
import { getUntrackedObject } from "react-tracked";
import { useNotificationDispatch } from "../../../../components/notifications/NotificationContext";
import Axios from "axios";
import Config from "../../../../Config";
import useConfiguration from "../../../../utils/useConfiguration";
import LoadingConfiguration from "../../../../ui/loadingIndicators/LoadingConfiguration";

const DesignerBox = styled(Box)(({theme}) => ({
    background: theme.palette.mode === "dark" ?  theme.palette.background.paper :  theme.palette.background.paper,
    width: "100%",
    height: "100%",
}));

export default function WorkflowDesigner() {
    const contentId = useDataContextById<{_hid: string; contentId: string}>("contentId")?.contentId;
    const {data: workflowData, isLoading, remove: clearWorkflowConfiguration} = useConfiguration<IWorkflowConfiguration>(contentId ? `/workflows/${contentId}` : undefined, {});
    const notify = useNotificationDispatch();

    const onSave = async (workflow: IWorkflowConfiguration) => {
        try {
            // Create Workflow
            if (!contentId) {
                await Axios.post(`${Config.backend_uri}/workflows`, workflow);
                notify({type: "NEW", notification: {
                    title: "Workflow",
                    message: `Saved a new workflow`,
                }})
            }

            // update content
            if (contentId) {
                await Axios.put(`${Config.backend_uri}/workflows/${contentId}`, workflow);
                notify({type: "NEW", notification: {
                    title: "Workflow",
                    message: `Updated workflow`,
                }});
                clearWorkflowConfiguration();
            }
        } catch (e: any) {
            notify({type: "NEW", notification: {
                severity: "error",
                title: `Could not save Entity`,
                message: e.message,
            }});
            throw e;
        }
    }


    if (contentId && isLoading) {
        return <LoadingConfiguration />
    }


    return <DataContextProvider root={true}>
        <WorkflowDesignerProvider
                workflowConfiguration={contentId && workflowData ? workflowData : undefined}
                nodes={contentId ?
                    workflowData?.scope ? workflowData.scope.map(node => ({...node, type: node.data.nodeReference.nodeType})) : []    
                : [
                    { id: 'selectTrigger', type: NodeType.select, position: { x: 50, y: 50 }, data: { nodeReference: {_hid: "selectTrigger", type: "nodeTypeMeta", bundle: "system", name: "new", label: "Choose a Trigger", nodeType: NodeType.trigger}, configurationData: {_hid: generateTemporaryHid("NodeConfiguration")},} },
                    { id: 'selectAction', type: NodeType.select, position: { x: 350, y: 51 }, data: { nodeReference: {_hid: "selectAction", type: "nodeTypeMeta", bundle: "system", name: "new", label: "Choose an Action", nodeType: NodeType.action}, configurationData: {_hid: generateTemporaryHid("NodeConfiguration")},} },
                ]}
                edges={contentId ?
                    workflowData?.edges ? workflowData.edges : []    
                : [
                    { id: generateTemporaryHid("Edge"), source: 'selectTrigger', target: 'selectAction'},
                ]}
            >
                <WorkflowDesignerComponent 
                    onSave={onSave}
                />
            </WorkflowDesignerProvider>
    </DataContextProvider>

}

type ContentDesignerComponentProps = {
    onSave?: (workflow: IWorkflowBackend) => void;
}

function WorkflowDesignerComponent(props: ContentDesignerComponentProps) {
    const {onSave} = props;
    const {edges, nodes, workflowConfiguration} = useWorkflowDesignerState();
    const dispatch = useWorkflowDesignerDispatch();
    const dispatchContext = useDataContentDispatch();
    const nodeTypes = useMemo(() => (availableNodes), []);

     const edgeTypes = useMemo(() => ({
        default: EdgeLine,
        edgeLine: EdgeLine,
      }), []);
    
      const onNodesChange: OnNodesChange = useCallback(
        (changes) => dispatch({type: "NODE_CHANGE", nodes: changes}),
        [dispatch]
      );
      const onEdgesChange: OnEdgesChange = useCallback(
        (changes) => dispatch({type: "EDGE_CHANGE", edges: changes}),
        [dispatch]
      );
      const onConnect: OnConnect = useCallback(
        (connection) => dispatch({type: "CONNECT", connection}),
        [dispatch]
      );

      const newNodeInfos = useRef<IConnectionLineNewNode>();
      const onConnectEnd: OnConnectEnd = () => {
        if (newNodeInfos.current && newNodeInfos.current.newNode && newNodeInfos.current.fromNode) {
            dispatch({type: "ADD_NEW_NODE", toX: newNodeInfos.current.toX, toY: newNodeInfos.current.toY, fromNodeId: newNodeInfos.current.fromNode.id})
        } 
      }

    const save = async () => {
        const nodesUntracked = getUntrackedObject(nodes);
        const workflowConfigurationUntracked = getUntrackedObject(workflowConfiguration);
        const edgesUntracked = getUntrackedObject(edges);

        if (nodesUntracked && workflowConfigurationUntracked && edgesUntracked) {
            const valuesToSend: IWorkflowBackend = {
                ...workflowConfigurationUntracked as IWorkflowConfiguration,
                scope: nodesUntracked.map(n => ({
                    id: n.id,
                    position: {
                        x: n.position.x,
                        y: n.position.y,
                    },
                    data: {
                        ...n.data,
                        nodeReference: n.data.nodeReference._hid.toString(),
                    }
                })) as IWorkflowBackend["scope"],
                edges: edgesUntracked,
            };
    
            if (onSave) {
                onSave(valuesToSend);
            }
        }
    };

    useEffect(() => {
        dispatchContext({
            type: "SET_CONTEXT", 
            schema: {
                yesNo: {
                    _hid: generateTemporaryHid("Field__boolean"),
                    type: 'field',
                    fieldType: 'boolean',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'verbose',
                    label: 'Verbose Output',
                    optional: true,
                    defaultValue: false,
                },
                text: {
                    _hid: generateTemporaryHid("Field__string"),
                    type: 'field',
                    fieldType: 'string',
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    name: 'verbose',
                    label: 'Custom message',
                }
            },
            values: {_hid: "", text: "Hello World!", yesNo: false},
            key: "test",
        }); 
    }, [dispatchContext]);

    return <Section>
        <SectionHeader
            title={t(`Change Workflow`)}
            subtitle="Changes a workflows behavior"
            actions={<>
                <Button onClick={save}><T>Save</T></Button>
            </>}
        />
        <SectionContent> 
            <SidebarRight
                id={"workflowDesignerSidebar"}
                open={true}
                sidebar={<WorkflowDesignerSidebar />}
            >

                <DesignerBox>
                    <ReactFlow 
                        nodes={nodes} 
                        edges={edges} 
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        nodeTypes={nodeTypes}
                        edgeTypes={edgeTypes}
                        connectionLineComponent={(props) => <ConnectionLine {...props} newNodeCallback={(data) => { newNodeInfos.current = data; }} />}
                        fitView
                        onConnectEnd={onConnectEnd}
                        // isValidConnection={(connection) => {
                        //     console.log("Connection valid?", connection); 
                        //     return false;
                        // }}
                    >
                        <Background />
                        <Controls />
                    </ReactFlow>
                </DesignerBox>

            </SidebarRight>
        </SectionContent>
    </Section>
}