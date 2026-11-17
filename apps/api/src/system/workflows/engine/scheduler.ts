import type { IWorkflowEdge, IWorkflowNode } from "herp-types";
import type { INodeRun } from "./types.js";
import { DEFAULT_BRANCH } from "./NodeType.js";
import NodeTypeService from "./NodeTypeService.js";

/**
 * The graph-scheduling core shared by the main engine loop and the
 * SubgraphRunner (loop containers run the SAME ready/dead-edge semantics on
 * their restricted child-node set). A node is ready when every incoming edge
 * is satisfied (source done AND released that edge's branch) or dead; nodes
 * whose every incoming edge is dead are unreachable (computed as a fixpoint).
 *
 * Runs carrying a `containerId` (loop child runs in the job trace) are
 * ignored: they belong to their container's subgraph and must never satisfy
 * edges of the graph this scheduler walks (the SubgraphRunner passes its own
 * per-iteration runs, which carry no containerId).
 */

interface IEdgeState {
    done: Map<string, INodeRun>;
    unreachable: Set<string>;
    edgeSatisfied: (edge: IWorkflowEdge) => boolean;
    edgeDead: (edge: IWorkflowEdge) => boolean;
}

/** One shared derivation of the graph state: the done-run map, the
 *  unreachable fixpoint and the edge predicates both consumers need.
 *
 *  Unreachable fixpoint: a node is unreachable when it has no incoming edges
 *  or every incoming edge is dead (source done on another branch, or source
 *  itself unreachable). The FIRED trigger is protected by its seeded
 *  done-run; UNFIRED triggers of multi-trigger workflows have no incoming
 *  edges, become unreachable, and thus their outgoing edges are dead — joins
 *  fed by several triggers proceed correctly. */
function buildEdgeState(
    allNodes: IWorkflowNode[],
    edges: IWorkflowEdge[],
    nodeRuns: INodeRun[],
    nodes: Map<string, IWorkflowNode>,
): IEdgeState {
    const done = new Map<string, INodeRun>();
    for (const run of nodeRuns) {
        if (run.containerId !== undefined) { continue; } // loop child runs are subgraph-internal
        if (run.status === "done") { done.set(run.nodeId, run); }
    }
    const unreachable = new Set<string>();
    const edgeDead = (edge: IWorkflowEdge): boolean => {
        if (unreachable.has(edge.from)) { return true; }
        const sourceRun = done.get(edge.from);
        if (!sourceRun) { return false; }
        return (edge.fromBranch ?? DEFAULT_BRANCH) !== (sourceRun.branch ?? DEFAULT_BRANCH);
    };
    const edgeSatisfied = (edge: IWorkflowEdge): boolean => {
        const sourceRun = done.get(edge.from);
        if (!sourceRun) { return false; }
        return (edge.fromBranch ?? DEFAULT_BRANCH) === (sourceRun.branch ?? DEFAULT_BRANCH);
    };
    for (let changed = true; changed;) {
        changed = false;
        for (const node of allNodes) {
            if (done.has(node.id) || unreachable.has(node.id)) { continue; }
            const incoming = edges.filter(e => e.to === node.id && nodes.has(e.from));
            if (incoming.length === 0 || incoming.every(edgeDead)) {
                unreachable.add(node.id);
                changed = true;
            }
        }
    }
    return { done, unreachable, edgeSatisfied, edgeDead };
}

/** Nodes that are neither done nor provably unreachable — with no ready
 *  node left they sit in a cycle or behind an unsatisfiable join. */
export function stuckNodes(
    allNodes: IWorkflowNode[],
    edges: IWorkflowEdge[],
    nodeRuns: INodeRun[],
    nodes: Map<string, IWorkflowNode>,
): string[] {
    const { done, unreachable } = buildEdgeState(allNodes, edges, nodeRuns, nodes);
    return allNodes
        .filter(n => !done.has(n.id) && !unreachable.has(n.id)
            && !NodeTypeService.getInstance().isTrigger(n.nodeType))
        .map(n => n.id);
}

/** The next executable node. An incoming edge is *satisfied* when its
 *  source is done and released the edge's branch; it is *dead* when its
 *  source is done with a different branch or the source itself became
 *  unreachable (computed transitively). A node is ready when at least
 *  one incoming edge is satisfied and none is still open — i.e. it waits
 *  for all still-possible sources and ignores dead ones. This makes
 *  branch merges (if/else diamond) join correctly. Document order breaks
 *  ties, keeping execution deterministic. */
export function nextReadyNode(
    allNodes: IWorkflowNode[],
    edges: IWorkflowEdge[],
    nodeRuns: INodeRun[],
    nodes: Map<string, IWorkflowNode>,
): IWorkflowNode | undefined {
    const { done, unreachable, edgeSatisfied, edgeDead } = buildEdgeState(allNodes, edges, nodeRuns, nodes);

    for (const node of allNodes) {
        if (done.has(node.id) || unreachable.has(node.id)) { continue; }
        if (NodeTypeService.getInstance().isTrigger(node.nodeType)) { continue; }
        const incoming = edges.filter(e => e.to === node.id && nodes.has(e.from));
        const open = incoming.some(e => !edgeSatisfied(e) && !edgeDead(e));
        if (!open && incoming.some(edgeSatisfied)) { return node; }
    }
    return undefined;
}
