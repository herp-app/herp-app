import type { Connection, Node, NodeDragHandler, OnConnect, OnEdgesChange, OnNodesChange } from 'reactflow';
import type { IListResponse, IWorkflow } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowNodeData } from './workflowTypes';
import { useCallback, useMemo, useState } from 'react';
import { Box, Button, Chip, styled } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import ReactFlow, { Background, Controls } from 'reactflow';
import 'reactflow/dist/style.css';
import './reactflow.css';
import { useSetAtom } from 'jotai';
import Section from '../../../../ui/section/Section';
import SectionContent from '../../../../ui/section/SectionContent';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SidebarRight from '../../../../ui/SidebarRight';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import T, { useT } from '../../../../components/translation/Translation';
import { addNotificationAtom } from '../../../../components/notifications/NotificationContext';
import { DataContextProvider, useDataContextById } from '../../../../app/dataContext/DataContext';
import useConfiguration from '../../../../utils/useConfiguration';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import { DesignerSave, useChanges, useDesignerSave } from '../_shared/save/DesignerSave';
import {
    WorkflowDesignerProvider,
    useWorkflowDesignerActions,
    useWorkflowEdges,
    useWorkflowMeta,
    useWorkflowNodes,
    useWorkflowSelectedNodeId,
    useWorkflowTraceJobId,
} from './WorkflowDesignerContext';
import { derivePlaceholders, extractWorkflowMeta, findContainerDrop, isValidConnection, toReactFlow } from './workflowMapping';
import { nodeRegistry } from './nodes/NodeRegistry';
import EdgeLine from './ui/EdgeLine';
import ConnectionLine from './ui/ConnectionLine';
import WorkflowDesignerSidebar from './WorkflowDesignerSidebar';
import WorkflowContextPublisher from './WorkflowContextPublisher';
import WorkflowSync from './WorkflowSync';
import { WorkflowTraceProvider } from './trace/WorkflowTraceContext';

const DesignerBox = styled(Box)(({ theme }) => ({
    background: theme.palette.background.paper,
    width: '100%',
    height: '100%',
}));

/**
 * Workflow designer (Phase 3 rebuild): ReactFlow canvas on the new
 * nodes/edges model, per-instance Jotai state, central history, whole-doc
 * save through DesignerSave, and design-time context publication for the
 * pill picker. Editing an existing workflow reads `contentId` from the
 * routing data context; without one it starts a blank new workflow.
 */
export default function WorkflowDesigner() {
    const contentId = useDataContextById<{ _hid: string; contentId: string }>('contentId')?.contentId;

    // Key the ENTIRE designer subtree by the routed contentId: AdminRouting
    // renders the identical element for workflowAdd/workflowEdit, so a
    // contentId change while mounted reconciles instead of remounting. The
    // key swaps HistoryProvider, DesignerSave, loader, provider and
    // WorkflowSync together — fresh seed, undo stack, pending-change set and
    // tempHid/baseline. Keying only the inner provider would leak the
    // previous workflow's undo entries and pending ops into the new session.
    return <DataContextProvider
        key={contentId ?? 'new'}
        contextName="workflowDesigner"
        root={true}
    >
        <HistoryProvider>
            <DesignerSave>
                <WorkflowDesignerLoader contentId={contentId} />
            </DesignerSave>
        </HistoryProvider>
    </DataContextProvider>;
}

function WorkflowDesignerLoader({ contentId }: { contentId?: string }) {
    const { data: workflow, isLoading } = useConfiguration<IWorkflow>(contentId ? `/workflows/${contentId}` : undefined);
    const { data: nodeTypes } = useConfiguration<IListResponse<INodeTypeDescriptor>>('/workflows/nodeTypes');

    const descriptors = useMemo<Map<string, INodeTypeDescriptor>>(
        () => new Map((nodeTypes?.data ?? []).map((descriptor) => [descriptor.id, descriptor])),
        [nodeTypes],
    );

    // The provider seeds its per-instance atoms on first render — hold
    // rendering until both the workflow (when editing) and the node-type
    // descriptors are available.
    if (!nodeTypes || (contentId && (isLoading || !workflow))) {
        return <LoadingConfiguration />;
    }

    const initial = contentId && workflow
        ? toReactFlow(workflow, descriptors)
        : { nodes: [], edges: [] };
    const initialMeta = contentId && workflow ? extractWorkflowMeta(workflow) : {};

    return <WorkflowDesignerProvider
        initialNodes={initial.nodes}
        initialEdges={initial.edges}
        initialMeta={initialMeta}
    >
        <WorkflowDesignerComponent contentId={contentId} />
    </WorkflowDesignerProvider>;
}

function WorkflowDesignerComponent({ contentId }: { contentId?: string }) {
    const t = useT();
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();
    const meta = useWorkflowMeta();
    const actions = useWorkflowDesignerActions();
    const { save } = useDesignerSave();
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;
    const notify = useSetAtom(addNotificationAtom);

    // Trace mode: the canvas becomes a read-only overlay of one job's trace.
    const traceJobId = useWorkflowTraceJobId();
    const traceMode = traceJobId !== undefined;

    // A freshly created workflow adopts the SaveResult hid as its contentId
    // so subsequent saves become updates.
    const [createdHid, setCreatedHid] = useState<string | undefined>(undefined);
    const hid = contentId ?? createdHid;

    const nodeTypes = useMemo(() => nodeRegistry, []);
    const edgeTypes = useMemo(() => ({
        default: EdgeLine,
        edgeLine: EdgeLine,
    }), []);

    // Empty-state hints ("Add trigger" / "Add action"): a render-time overlay
    // appended to the canvas arrays only — never in the store, the history or
    // the saved workflow. Clicking one selects its id (the sidebar shows the
    // fitting picker); other ReactFlow changes targeting placeholder ids fall
    // through applyNodeChanges as unknown-id no-ops.
    const selectedNodeId = useWorkflowSelectedNodeId();
    const placeholders = useMemo(
        () => (traceMode ? { nodes: [], edges: [] } : derivePlaceholders(nodes)),
        [nodes, traceMode],
    );
    const displayNodes: Node[] = useMemo(
        () => (placeholders.nodes.length === 0
            ? nodes
            : [...nodes, ...placeholders.nodes.map((node) => ({ ...node, selected: node.id === selectedNodeId }))]),
        [nodes, placeholders, selectedNodeId],
    );
    const onPaneClick = useCallback(() => actions.selectPlaceholder(undefined), [actions]);
    const displayEdges = useMemo(
        () => (placeholders.edges.length === 0 ? edges : [...edges, ...placeholders.edges]),
        [edges, placeholders],
    );

    const onNodesChange: OnNodesChange = useCallback(
        (changes) => actions.applyNodeChanges(changes),
        [actions],
    );
    const onEdgesChange: OnEdgesChange = useCallback(
        (changes) => actions.applyEdgeChanges(changes),
        [actions],
    );
    const onConnect: OnConnect = useCallback(
        (connection) => actions.connect(connection),
        [actions],
    );
    const checkConnection = useCallback(
        (connection: Connection) => isValidConnection(connection, nodes, edges).valid,
        [nodes, edges],
    );

    // Drop-into-container (chosen v1 variant): dropping a node with its
    // center inside a loop container's box reparents it (position becomes
    // container-relative, extent clamps it from then on). Dragging OUT is
    // impossible with extent:'parent' — the node-edit sidebar offers
    // "Remove from loop" instead.
    const onNodeDragStop: NodeDragHandler = useCallback((_event, node) => {
        const drop = findContainerDrop(node as Node<WorkflowNodeData>, nodes);
        if (drop) actions.reparentNode(node.id, drop.parentId, drop.position);
    }, [actions, nodes]);

    const handleSave = useCallback(async () => {
        try {
            const results = await save();
            const created = results.find((result) => result.type === 'workflow' && result.tempHid);
            if (created) setCreatedHid(created.hid);
            notify({
                title: 'Workflow',
                message: hid ? 'Updated workflow' : 'Saved a new workflow',
                severity: 'success',
            });
        } catch (error) {
            notify({
                title: 'Workflow',
                message: error instanceof Error ? error.message : 'Saving the workflow failed',
                severity: 'error',
            });
        }
    }, [save, notify, hid]);

    // Trace mode disables every edit interaction: no dragging, no new
    // connections, no delete key — the graph is a read-only overlay until
    // "Back to editing" (sidebar) clears the trace job.
    const canvas = (
        <SidebarRight
            id={'workflowDesignerSidebar'}
            open={true}
            sidebar={<WorkflowDesignerSidebar />}
        >
            <DesignerBox>
                <ReactFlow
                    nodes={displayNodes}
                    edges={displayEdges}
                    onNodesChange={onNodesChange}
                    onEdgesChange={onEdgesChange}
                    onConnect={onConnect}
                    onNodeDragStop={traceMode ? undefined : onNodeDragStop}
                    onPaneClick={onPaneClick}
                    isValidConnection={checkConnection}
                    nodeTypes={nodeTypes}
                    edgeTypes={edgeTypes}
                    connectionLineComponent={ConnectionLine}
                    nodesDraggable={!traceMode}
                    nodesConnectable={!traceMode}
                    edgesUpdatable={!traceMode}
                    deleteKeyCode={traceMode ? null : 'Backspace'}
                    fitView
                >
                    <Background />
                    <Controls />
                </ReactFlow>
            </DesignerBox>
        </SidebarRight>
    );

    return <Section>
        <SectionHeader
            title={typeof meta.label === 'string' && meta.label ? meta.label : t('Workflow Designer')}
            subtitle="Design the workflow's trigger and control flow"
            actions={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {traceMode && <Chip
                        size="small"
                        color="info"
                        label={<T>Trace mode</T>}
                        onDelete={() => actions.setTraceJob(undefined)}
                    />}
                    <DesignerHistoryButtons />
                    <Button
                        size="small"
                        variant="contained"
                        startIcon={<SaveIcon />}
                        disabled={!hasChanges || traceMode}
                        onClick={handleSave}
                        sx={{ ml: 1 }}
                    >
                        <T>Save</T>
                    </Button>
                </Box>
            }
        />
        <SectionContent>
            <WorkflowSync hid={hid} />
            <WorkflowContextPublisher />
            {traceJobId
                ? <WorkflowTraceProvider jobId={traceJobId}>{canvas}</WorkflowTraceProvider>
                : canvas}
        </SectionContent>
    </Section>;
}
