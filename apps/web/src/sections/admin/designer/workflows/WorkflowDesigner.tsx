import type {
    Connection, ConnectionLineComponentProps, Edge, Node, NodeChange, NodeDragHandler, OnConnect, OnConnectEnd, OnEdgesChange,
    OnNodesChange, ReactFlowInstance, SelectionDragHandler,
} from 'reactflow';
import { Alert, Button } from "herp-ui";
import type { IListResponse, IWorkflow } from 'herp-types';
import type { INodeTypeDescriptor, WorkflowGhostData, WorkflowNodeData } from './workflowTypes';
import type { ConnectionDropState } from './ui/ConnectionLine';
import type { WorkflowNodeMove } from './WorkflowDesignerContext';
import type { WorkflowDropFeedback } from './WorkflowDropFeedbackContext';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box, Chip, styled } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import ReactFlow, { Background, ControlButton, Controls, Panel, getRectOfNodes, getTransformForBounds } from 'reactflow';
import { WORKFLOW_MAX_CONTAINER_DEPTH } from 'herp-types';
import { toPng } from 'html-to-image';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { useTheme } from '@mui/material';
import 'reactflow/dist/style.css';
import './reactflow.css';
import Section from '../../../../ui/section/Section';
import SectionContent from '../../../../ui/section/SectionContent';
import SectionHeader from '../../../../ui/section/SectionHeader';
import SidebarRight from '../../../../ui/SidebarRight';
import LoadingConfiguration from '../../../../ui/loadingIndicators/LoadingConfiguration';
import T, { useT } from '../../../../components/translation/Translation';
import { DataContextProvider, useDataContextById } from '../../../../app/dataContext/DataContext';
import useConfiguration from '../../../../utils/useConfiguration';
import { HistoryProvider } from '../_shared/history/HistoryProvider';
import { DesignerHistoryButtons } from '../_shared/history/DesignerHistoryButtons';
import { DesignerSave, useChanges } from '../_shared/save/DesignerSave';
import DesignerSaveModal from '../_shared/save/DesignerSaveModal';
import type { SaveResult } from '../_shared/save/references';
import {
    WorkflowDesignerProvider,
    useWorkflowDesignerActions,
    useWorkflowEdges,
    useWorkflowMeta,
    useWorkflowNodes,
    useRequestedTraceJob,
    useWorkflowTraceJobId,
} from './WorkflowDesignerContext';
import {
    DEFAULT_BRANCH,
    GHOST_EDGE_ID,
    GHOST_NODE_ID,
    GROUP_CHILD_MIN_X,
    PLACEHOLDER_LOOP_START_PREFIX,
    GROUP_CHILD_MIN_Y,
    NODE_DRAG_MIME,
    WORKFLOW_COMMENT_NODE_TYPE,
    WORKFLOW_GHOST_NODE_TYPE,
    WORKFLOW_PLACEHOLDER_NODE_TYPE,
    absolutePosition,
    canPlaceInContainer,
    derivePlaceholders,
    dragGestureNodeId,
    extractWorkflowMeta,
    isOverlayNodeId,
    isValidConnection,
    resolveContainerDrop,
    toReactFlow,
    withContainerStructureErrors,
    withLevelEdgeZIndex,
    withLevelZIndex,
} from './workflowMapping';
import { nodeRegistry } from './nodes/NodeRegistry';
import EdgeLine from './ui/EdgeLine';
import ConnectionLine, { IDLE_DROP_STATE } from './ui/ConnectionLine';
import WorkflowDesignerSidebar from './WorkflowDesignerSidebar';
import WorkflowContextPublisher from './WorkflowContextPublisher';
import WorkflowSync from './WorkflowSync';
import { WorkflowTraceProvider } from './trace/WorkflowTraceContext';
import { WorkflowHidProvider } from './WorkflowHidContext';
import { WorkflowDropFeedbackProvider, sameDropFeedback } from './WorkflowDropFeedbackContext';
import outer from "../../../../ui/spacing/outerSpacing.module.css";
import { initialViewport } from './utils/initialViewport';

/**
 * @file The workflow designer page: loads the workflow and the node-type descriptors, then
 * renders the ReactFlow canvas (placeholders, edge-drop ghost, palette drag & drop, comment
 * drag-along, image export, nested loop containers with per-level layering, drop target
 * feedback and the drop refusal hint), the sidebar, the save modal, the context publisher and
 * the saved-hid provider for sidebar widgets such as the scan trigger's QR code builder. A run
 * picked in the run list opens straight in trace mode.
 */

/** Widest zoom-out (ReactFlow default is 0.5) — large graphs need to fit. */
const MIN_ZOOM = 0.25;

/** How long a refused drop keeps its hint on the canvas. */
const REFUSAL_HINT_MS = 4000;

/** The edge-drop ghost renders above every nesting level (two z layers per
 *  level, see withLevelZIndex). */
const GHOST_Z_INDEX = 2 * (WORKFLOW_MAX_CONTAINER_DEPTH + 1);

const DesignerBox = styled(Box)(({ theme }) => ({
    background: theme.palette.background.paper,
    width: '100%',
    height: '100%',
}));

/**
 * Workflow designer: a ReactFlow canvas on the nodes/edges model,
 * per-instance Jotai state, central history, whole-doc save through
 * DesignerSave, and design-time context publication for the pill picker.
 * Editing an existing workflow reads `contentId` from the routing data
 * context. Without one, it starts a blank new workflow.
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
    const pendingChanges = useChanges();
    const hasChanges = pendingChanges.length > 0;

    // Trace mode: the canvas becomes a read-only overlay of one job's trace.
    const traceJobId = useWorkflowTraceJobId();
    const traceMode = traceJobId !== undefined;
    // A run picked in the run list opens straight in trace mode.
    useRequestedTraceJob(contentId);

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
    // the saved workflow. Clicking one opens its in-place picker popover;
    // ReactFlow changes targeting overlay ids never reach the store.
    const placeholders = useMemo(
        () => (traceMode ? { nodes: [], edges: [] } : derivePlaceholders(nodes, edges)),
        [nodes, edges, traceMode],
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

    // ── Edge-drop ghost ──────────────────────────────────────────────
    // Resting a dragged connection over empty canvas arms the drop (the
    // ConnectionLine shows the hint and reports through this ref); releasing
    // spawns a pending ghost node with the node picker. Picking materializes
    // node + edge in ONE history entry; closing the picker discards it.
    const dropStateRef = useRef<ConnectionDropState>(IDLE_DROP_STATE);
    const connectionLineComponent = useCallback(
        (props: ConnectionLineComponentProps) => (
            <ConnectionLine {...props} onDropStateChange={(state) => { dropStateRef.current = state; }} />
        ),
        [],
    );
    const [pendingGhost, setPendingGhost] = useState<{
        position: { x: number; y: number };
        fromNodeId: string;
        fromBranch: string;
    } | undefined>(undefined);

    const onConnectEnd: OnConnectEnd = useCallback(() => {
        const state = dropStateRef.current;
        dropStateRef.current = IDLE_DROP_STATE;
        if (traceMode || !state.wouldSpawn || !state.fromNodeId) return;
        setPendingGhost({
            position: { x: state.x, y: state.y },
            fromNodeId: state.fromNodeId,
            fromBranch: state.fromBranch ?? DEFAULT_BRANCH,
        });
    }, [traceMode]);

    const cancelGhost = useCallback(() => setPendingGhost(undefined), []);
    const materializeGhost = useCallback((descriptor: INodeTypeDescriptor) => {
        if (!pendingGhost) return;
        // Dragged from a container's loop-start chip: the new node becomes a
        // ROOT child of that container — the engine's virtual start wires it
        // implicitly, so no edge is created.
        const loopContainerId = pendingGhost.fromNodeId.startsWith(PLACEHOLDER_LOOP_START_PREFIX)
            ? pendingGhost.fromNodeId.slice(PLACEHOLDER_LOOP_START_PREFIX.length)
            : undefined;
        // A source inside a loop container forces the new node into the same
        // container (a cross-level edge would be rejected) — position becomes
        // relative to the (possibly nested) container and keeps clear of the
        // label row.
        const fromNode = nodes.find((n) => n.id === pendingGhost.fromNodeId);
        const container = loopContainerId
            ? nodes.find((n) => n.id === loopContainerId)
            : fromNode?.parentNode
                ? nodes.find((n) => n.id === fromNode.parentNode)
                : undefined;
        const origin = container ? absolutePosition(container, nodes) : undefined;
        const position = origin
            ? {
                x: Math.max(GROUP_CHILD_MIN_X, pendingGhost.position.x - origin.x),
                y: Math.max(GROUP_CHILD_MIN_Y, pendingGhost.position.y - origin.y),
            }
            : pendingGhost.position;
        actions.addNodePlaced(
            descriptor,
            position,
            loopContainerId ? undefined : { nodeId: pendingGhost.fromNodeId, branch: pendingGhost.fromBranch },
            container?.id,
        );
        setPendingGhost(undefined);
    }, [actions, nodes, pendingGhost]);

    // Types the ghost may become: no triggers (they never take an inbound
    // edge), no comments (they take no connections); inside a loop only what
    // the container accepts (loops up to the nesting limit, no pausing
    // nodes — see canPlaceInContainer).
    const ghostFilter = useCallback((descriptor: INodeTypeDescriptor) => {
        if (descriptor.trigger || descriptor.decorative === true) return false;
        const containerId = pendingGhost?.fromNodeId.startsWith(PLACEHOLDER_LOOP_START_PREFIX)
            ? pendingGhost.fromNodeId.slice(PLACEHOLDER_LOOP_START_PREFIX.length)
            : nodes.find((n) => n.id === pendingGhost?.fromNodeId)?.parentNode;
        return containerId === undefined || canPlaceInContainer(descriptor, containerId, nodes);
    }, [nodes, pendingGhost]);

    const ghost = useMemo((): { nodes: Node<WorkflowGhostData>[]; edges: Edge[] } => {
        if (!pendingGhost || traceMode) return { nodes: [], edges: [] };
        return {
            nodes: [{
                id: GHOST_NODE_ID,
                type: WORKFLOW_GHOST_NODE_TYPE,
                position: pendingGhost.position,
                draggable: false,
                selectable: true,
                connectable: false,
                deletable: false,
                zIndex: GHOST_Z_INDEX,
                style: { width: 200 },
                data: { filter: ghostFilter, onPick: materializeGhost, onCancel: cancelGhost },
            }],
            edges: [{
                id: GHOST_EDGE_ID,
                source: pendingGhost.fromNodeId,
                sourceHandle: pendingGhost.fromBranch,
                target: GHOST_NODE_ID,
                // Built-in bezier — same reasoning as the placeholder edge.
                type: 'simplebezier',
                animated: true,
                deletable: false,
                focusable: false,
                style: { opacity: 0.5, pointerEvents: 'none' },
            }],
        };
    }, [pendingGhost, traceMode, ghostFilter, materializeGhost, cancelGhost]);

    // ── Drop feedback ────────────────────────────────────────────────
    // While a node is dragged, the container it would land in is marked
    // (accept / refuse, see WorkflowGroupNode); a refusal shows its reason
    // as a canvas hint — during the drag and for a moment after the drop
    // was reverted. Never a notification.
    const [dropFeedback, setDropFeedback] = useState<WorkflowDropFeedback | undefined>(undefined);
    const [refusalHint, setRefusalHint] = useState<{ reason: string; at: number } | undefined>(undefined);
    useEffect(() => {
        if (!refusalHint) return undefined;
        const timer = setTimeout(() => setRefusalHint(undefined), REFUSAL_HINT_MS);
        return () => clearTimeout(timer);
    }, [refusalHint]);
    const hint = dropFeedback?.refusal ?? refusalHint?.reason;

    // ── Palette drag & drop ──────────────────────────────────────────
    // Sidebar palette entries are draggable (NODE_DRAG_MIME carries the node
    // type id); dropping places the node at the cursor — onto a (nested)
    // loop container box directly as its child of the innermost container.
    // Click-to-add stays untouched.
    const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null);
    const theme = useTheme();

    // Starting view, once the nodes are measured: fitted between 60 % and 100 %, a long workflow
    // starts at its trigger (utils/initialViewport) instead of ReactFlow's `fitView`.
    const canvasRef = useRef<HTMLDivElement>(null);
    const startViewSet = useRef(false);
    useEffect(() => {
        if (startViewSet.current || !rfInstance || !canvasRef.current) return;
        const measured = rfInstance.getNodes();
        if (measured.length === 0 || measured.some((node) => !node.width || !node.height)) return;
        const { clientWidth, clientHeight } = canvasRef.current;
        rfInstance.setViewport(initialViewport(getRectOfNodes(measured), clientWidth, clientHeight));
        startViewSet.current = true;
    });

    // PNG export of the CANVAS CONTENT (nodes + edges, not controls/minimap):
    // capture the viewport layer re-transformed to fit the node bounds — the
    // on-screen pan/zoom stays untouched. Resolution scales up to a hard cap
    // so huge graphs cannot allocate absurd canvases.
    const handleExportImage = useCallback(async () => {
        const flowNodes = rfInstance?.getNodes() ?? [];
        const viewport = document.querySelector<HTMLElement>('.react-flow__viewport');
        if (!viewport || flowNodes.length === 0) return;
        const bounds = getRectOfNodes(flowNodes);
        const padding = 40;
        const scale = Math.min(1.5, 4096 / Math.max(bounds.width + padding * 2, bounds.height + padding * 2, 1));
        const width = Math.round((bounds.width + padding * 2) * scale);
        const height = Math.round((bounds.height + padding * 2) * scale);
        const [x, y, zoom] = getTransformForBounds(bounds, width, height, MIN_ZOOM, 2);
        try {
            const dataUrl = await toPng(viewport, {
                width,
                height,
                backgroundColor: theme.palette.background.paper,
                style: {
                    width: `${width}px`,
                    height: `${height}px`,
                    transform: `translate(${x}px, ${y}px) scale(${zoom})`,
                },
            });
            const anchor = document.createElement('a');
            anchor.href = dataUrl;
            anchor.download = `${typeof meta.name === 'string' && meta.name ? meta.name : 'workflow'}.png`;
            anchor.click();
        } catch (error) {
            console.error('[WorkflowDesigner] canvas image export failed', error);
        }
    }, [rfInstance, theme, meta.name]);
    const { data: nodeTypesList } = useConfiguration<IListResponse<INodeTypeDescriptor>>('/workflows/nodeTypes');
    const descriptors = useMemo<Map<string, INodeTypeDescriptor>>(
        () => new Map((nodeTypesList?.data ?? []).map((descriptor) => [descriptor.id, descriptor])),
        [nodeTypesList],
    );
    const onDragOver = useCallback((event: React.DragEvent) => {
        if (traceMode || !event.dataTransfer.types.includes(NODE_DRAG_MIME)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
    }, [traceMode]);
    const onDrop = useCallback((event: React.DragEvent) => {
        if (traceMode || !rfInstance) return;
        const descriptor = descriptors.get(event.dataTransfer.getData(NODE_DRAG_MIME));
        if (!descriptor) return;
        event.preventDefault();
        const cursor = rfInstance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
        // Center the node body on the cursor, then resolve the level with the
        // same geometry and rules a dragged node gets (resolveContainerDrop).
        const position = { x: Math.round(cursor.x - 100), y: Math.round(cursor.y - 28) };
        const probe: Node<WorkflowNodeData> = {
            id: '__palette-drop__',
            position,
            width: 200,
            height: 56,
            data: { descriptor, config: {}, inputs: {} },
        };
        const drop = resolveContainerDrop(probe, nodes);
        if (drop.kind === 'refused') {
            setRefusalHint({ reason: drop.reason, at: Date.now() });
            return;
        }
        if (drop.kind === 'move' && drop.parentId !== undefined) {
            actions.addNodePlaced(descriptor, drop.position, undefined, drop.parentId);
            return;
        }
        actions.addNodePlaced(descriptor, position);
    }, [traceMode, rfInstance, descriptors, nodes, actions]);

    // The canvas renders store nodes/edges plus the overlays (empty-state
    // placeholders, edge-drop ghost). Structural problems of the container
    // graph (hand-edited ymls) show as error chips, derived per render.
    // Nested loops are layered per level: a container's (transparent) body
    // must never swallow the clicks on its children's edges, an inner
    // container's body never those of the enclosing level (see
    // withLevelZIndex).
    const displayNodes: Node[] = useMemo(() => {
        const canvasNodes = withContainerStructureErrors(nodes);
        const all: Node[] = placeholders.nodes.length === 0 && ghost.nodes.length === 0
            ? canvasNodes
            : [...canvasNodes, ...placeholders.nodes, ...ghost.nodes];
        return withLevelZIndex(all);
    }, [nodes, placeholders, ghost]);
    const displayEdges = useMemo(() => {
        const all = placeholders.edges.length === 0 && ghost.edges.length === 0
            ? edges
            : [...edges, ...placeholders.edges, ...ghost.edges];
        return withLevelEdgeZIndex(all, displayNodes);
    }, [edges, placeholders, ghost, displayNodes]);

    // ── Moving nodes between loop levels ─────────────────────────────
    // Children are not clamped to their container: a drop resolves the
    // level from the node's center (resolveContainerDrop) — into the
    // innermost container under it, between nesting levels, or back out to
    // the enclosing level / the top level. Refused drops (nesting limit,
    // pausing nodes, triggers) snap back to where the drag started and show
    // the reason; the store re-checks every move (moveNodes).
    const dragOrigins = useRef<Map<string, { x: number; y: number }>>(new Map());
    const recordDragOrigins = useCallback((dragged: Node[]) => {
        dragOrigins.current = new Map(dragged.map((n) => [n.id, { ...n.position }]));
    }, []);
    const settleDrop = useCallback((dragged: Node[], gestureNodeId: string) => {
        setDropFeedback(undefined);
        const origins = dragOrigins.current;
        dragOrigins.current = new Map();
        const moves: WorkflowNodeMove[] = [];
        const reverts: NodeChange[] = [];
        let refusal: string | undefined;
        for (const node of dragged) {
            if (isOverlayNodeId(node.id)) continue;
            const result = resolveContainerDrop(node as Node<WorkflowNodeData>, nodes);
            if (result.kind === 'refused') {
                refusal = refusal ?? result.reason;
                const origin = origins.get(node.id);
                if (origin) reverts.push({ id: node.id, type: 'position', position: origin });
                continue;
            }
            moves.push({
                nodeId: node.id,
                parentId: result.kind === 'move' ? result.parentId : node.parentNode,
                position: result.position,
            });
        }
        if (moves.length > 0) actions.moveNodes(moves, gestureNodeId);
        if (reverts.length > 0) actions.applyNodeChanges(reverts);
        if (refusal) setRefusalHint({ reason: refusal, at: Date.now() });
    }, [actions, nodes]);
    const onNodeDragStop: NodeDragHandler = useCallback((_event, node, dragged) => {
        dragCompanions.current = null;
        settleDrop(dragged.length > 0 ? dragged : [node], dragGestureNodeId(dragged, node));
    }, [settleDrop]);
    const onSelectionDragStart: SelectionDragHandler = useCallback((_event, dragged) => {
        recordDragOrigins(dragged);
    }, [recordDragOrigins]);
    const onSelectionDragStop: SelectionDragHandler = useCallback((_event, dragged) => {
        if (dragged.length > 0) settleDrop(dragged, dragGestureNodeId(dragged, dragged[0]));
    }, [settleDrop]);

    // ── Comment drag-along ───────────────────────────────────────────
    // Dragging a comment box carries every intersecting node along. The
    // companions are captured ONCE at drag start (whatever lies in the box
    // when the drag begins — a moving box never "collects" new nodes);
    // top-level only: loop containers move as a whole (children follow via
    // relative positions), overlays are skipped.
    const dragCompanions = useRef<{ ids: string[]; last: { x: number; y: number } } | null>(null);
    const onNodeDragStart: NodeDragHandler = useCallback((event, node, dragged) => {
        recordDragOrigins(dragged.length > 0 ? dragged : [node]);
        if (node.type !== WORKFLOW_COMMENT_NODE_TYPE || !rfInstance) {
            dragCompanions.current = null;
            return;
        }
        // Drags starting on the solo-move grip (top-left) move ONLY the box —
        // precise repositioning without dragging the enclosed nodes along.
        if ((event.target as HTMLElement | null)?.closest?.('.workflow-comment-solo')) {
            dragCompanions.current = null;
            return;
        }
        const companions = rfInstance.getIntersectingNodes(node)
            .filter((other) => other.id !== node.id
                && !other.parentNode
                && other.type !== WORKFLOW_PLACEHOLDER_NODE_TYPE
                && other.type !== WORKFLOW_GHOST_NODE_TYPE);
        dragCompanions.current = { ids: companions.map((other) => other.id), last: { ...node.position } };
    }, [rfInstance, recordDragOrigins]);
    const onNodeDrag: NodeDragHandler = useCallback((_event, node) => {
        if (node.type !== WORKFLOW_COMMENT_NODE_TYPE) {
            // Drop target feedback — the same resolution the drop applies.
            const result = resolveContainerDrop(node as Node<WorkflowNodeData>, nodes);
            const next: WorkflowDropFeedback | undefined = result.kind === 'refused'
                ? { containerId: result.containerId, refusal: result.reason }
                : result.kind === 'move' && result.parentId !== undefined
                    ? { containerId: result.parentId }
                    : undefined;
            setDropFeedback((current) => (sameDropFeedback(current, next) ? current : next));
            return;
        }
        const state = dragCompanions.current;
        if (!state || node.type !== WORKFLOW_COMMENT_NODE_TYPE) return;
        const dx = node.position.x - state.last.x;
        const dy = node.position.y - state.last.y;
        state.last = { ...node.position };
        if ((dx === 0 && dy === 0) || state.ids.length === 0) return;
        const byId = new Map(nodes.map((n) => [n.id, n]));
        // The comment's own (unchanged) position leads the batch so the
        // history mergeKey (`move:<commentId>`) matches ReactFlow's own drag
        // changes — one undo restores the whole group.
        actions.applyNodeChanges([
            { id: node.id, type: 'position', position: { ...node.position } },
            ...state.ids.flatMap((id) => {
                const other = byId.get(id);
                if (!other) return [];
                return [{
                    id,
                    type: 'position' as const,
                    position: { x: other.position.x + dx, y: other.position.y + dy },
                }];
            }),
        ]);
    }, [nodes, actions]);

    // Saving runs through the shared DesignerSaveModal (progress, success
    // and errors live in the modal — the notification bell is reserved for
    // user-directed actionable items, never save feedback).
    const [saveModalOpen, setSaveModalOpen] = useState(false);
    const handleSaveSuccess = useCallback((results: SaveResult[]) => {
        const created = results.find((result) => result.type === 'workflow' && result.tempHid);
        if (created) setCreatedHid(created.hid);
    }, []);

    // Trace mode disables every edit interaction: no dragging, no new
    // connections, no delete key — the graph is a read-only overlay until
    // "Back to editing" (sidebar) clears the trace job.
    const canvas = (
        <SidebarRight
            id={'workflowDesignerSidebar'}
            open={true}
            sidebar={<WorkflowDesignerSidebar />}
        >
            <DesignerBox ref={canvasRef} onDragOver={onDragOver} onDrop={onDrop}>
                <WorkflowDropFeedbackProvider value={dropFeedback}>
                    <ReactFlow
                        onInit={setRfInstance}
                        nodes={displayNodes}
                        edges={displayEdges}
                        onNodesChange={onNodesChange}
                        onEdgesChange={onEdgesChange}
                        onConnect={onConnect}
                        onNodeDragStart={traceMode ? undefined : onNodeDragStart}
                        onNodeDrag={traceMode ? undefined : onNodeDrag}
                        onNodeDragStop={traceMode ? undefined : onNodeDragStop}
                        onSelectionDragStart={traceMode ? undefined : onSelectionDragStart}
                        onSelectionDragStop={traceMode ? undefined : onSelectionDragStop}
                        onConnectEnd={onConnectEnd}
                        isValidConnection={checkConnection}
                        nodeTypes={nodeTypes}
                        edgeTypes={edgeTypes}
                        connectionLineComponent={connectionLineComponent}
                        nodesDraggable={!traceMode}
                        nodesConnectable={!traceMode}
                        edgesUpdatable={!traceMode}
                        deleteKeyCode={traceMode ? null : 'Backspace'}
                        minZoom={MIN_ZOOM}
                    >
                        <Background />
                        <Controls>
                            <ControlButton onClick={handleExportImage} title={t('Export as image')}>
                                <PhotoCameraOutlinedIcon />
                            </ControlButton>
                        </Controls>
                        {hint && (
                            <Panel position="top-center">
                                <Alert severity="warning">
                                    <T>{hint}</T>
                                </Alert>
                            </Panel>
                        )}
                    </ReactFlow>
                </WorkflowDropFeedbackProvider>
            </DesignerBox>
        </SidebarRight>
    );

    return <Section>
        <SectionHeader
            title={typeof meta.label === 'string' && meta.label ? meta.label : t('Workflow Designer')}
            actions={
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    {meta.disabled === true && <Chip
                        size="small"
                        color="warning"
                        label={<T>Disabled</T>}
                    />}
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
                        onClick={() => setSaveModalOpen(true)} className={outer.ml1}
                    >
                        <T>Save</T>
                    </Button>
                </Box>
            }
        />
        <SectionContent>
            <DesignerSaveModal
                open={saveModalOpen}
                onClose={() => setSaveModalOpen(false)}
                onSuccess={handleSaveSuccess}
            />
            <WorkflowSync hid={hid} />
            <WorkflowContextPublisher />
            {/* The saved hid + unsaved flag for sidebar widgets (the scan
                trigger's QR code builder names the saved workflow). */}
            <WorkflowHidProvider hid={hid} unsaved={hasChanges}>
                {traceJobId
                    ? <WorkflowTraceProvider jobId={traceJobId}>{canvas}</WorkflowTraceProvider>
                    : canvas}
            </WorkflowHidProvider>
        </SectionContent>
    </Section>;
}
