import { describe, it, expect } from 'vitest';
import React, { useEffect } from 'react';
import { act, render } from '@testing-library/react';
import type { Node } from 'reactflow';
import type { IWorkflow } from 'herp-types';
import { WORKFLOW_NODE_TYPES } from 'herp-types';
import type { HistoryAPI, HistoryFlags } from '../_shared/history/HistoryProvider';
import type { WorkflowDesignerActions } from './WorkflowDesignerContext';
import type { INodeTypeDescriptor, WorkflowNodeData } from './workflowTypes';
import { HistoryProvider, useHistory, useHistoryFlags } from '../_shared/history/HistoryProvider';
import { WorkflowDesignerProvider, useWorkflowDesignerActions, useWorkflowNodes } from './WorkflowDesignerContext';
import { DEFAULT_BRANCH, dragGestureNodeId, extractWorkflowMeta, toReactFlow } from './workflowMapping';

/**
 * @file Store-level tests of the workflow designer context, run through the real provider and
 * the central history: a node whose persisted `parent` had to be detached (hand-edited yml)
 * keeps its error chip through revalidation until a move puts it into a loop, and a
 * multi-selection drop grabbed on any node merges with its drag into one undo step.
 */

// ── Helpers ────────────────────────────────────────────────────────────────

function createDescriptor(overrides: Partial<INodeTypeDescriptor> = {}): INodeTypeDescriptor {
    return {
        id: WORKFLOW_NODE_TYPES.fetch,
        group: 'data',
        label: 'Fetch content',
        branches: [DEFAULT_BRANCH],
        trigger: false,
        freeformInputs: false,
        compensable: false,
        container: false,
        ...overrides,
    };
}

const plainDescriptor = createDescriptor();
const forEachDescriptor = createDescriptor({ id: WORKFLOW_NODE_TYPES.forEach, group: 'logic', label: 'For each', container: true });
const descriptors = new Map([plainDescriptor, forEachDescriptor].map((d) => [d.id, d]));

function workflow(nodes: IWorkflow['nodes']): IWorkflow {
    return { _hid: 'Workflow.1', type: 'workflow', bundle: 'Bundle.1', name: 'test', label: 'Test', nodes, edges: [] };
}

interface Handles {
    actions: WorkflowDesignerActions;
    nodes: Node<WorkflowNodeData>[];
    history: HistoryAPI;
    flags: HistoryFlags;
}

function Bridge({ handles }: { handles: { current: Handles | null } }) {
    const actions = useWorkflowDesignerActions();
    const nodes = useWorkflowNodes();
    const history = useHistory();
    const flags = useHistoryFlags();
    useEffect(() => {
        handles.current = { actions, nodes, history, flags };
    });
    return null;
}

/** Mount the designer store with a loaded workflow (mapped like the page does). */
function mount(source: IWorkflow) {
    const { nodes, edges } = toReactFlow(source, descriptors);
    const handles: { current: Handles | null } = { current: null };
    render(
        <HistoryProvider>
            <WorkflowDesignerProvider initialNodes={nodes} initialEdges={edges} initialMeta={extractWorkflowMeta(source)}>
                <Bridge handles={handles} />
            </WorkflowDesignerProvider>
        </HistoryProvider>,
    );
    const get = (): Handles => {
        if (!handles.current) throw new Error('not mounted');
        return handles.current;
    };
    return {
        get,
        run: (fn: (h: Handles) => void): void => act(() => fn(get())),
        node: (id: string): Node<WorkflowNodeData> | undefined => get().nodes.find((n) => n.id === id),
    };
}

const ghostChip = (node: Node<WorkflowNodeData> | undefined): boolean =>
    (node?.data.errors ?? []).some((error) => error.includes('"ghost"'));

// ── Detached parents ─────────────────────────────────────────────────────

describe('WorkflowDesignerContext — a detached persisted parent', () => {
    const source = workflow([
        { id: 'loop', nodeType: forEachDescriptor.id, position: { x: 400, y: 0 } },
        { id: 'o', nodeType: plainDescriptor.id, position: { x: 0, y: 0 }, parent: 'ghost' },
    ]);

    it('keeps the error chip through revalidation (deselect, config edit)', () => {
        const store = mount(source);
        expect(store.node('o')?.parentNode).toBeUndefined();
        expect(ghostChip(store.node('o'))).toBe(true);

        store.run((h) => h.actions.applyNodeChanges([{ id: 'o', type: 'select', selected: true }]));
        store.run((h) => h.actions.applyNodeChanges([{ id: 'o', type: 'select', selected: false }]));
        expect(ghostChip(store.node('o'))).toBe(true);

        store.run((h) => h.actions.setNodeConfig('o', { note: 'edited' }));
        expect(ghostChip(store.node('o'))).toBe(true);
    });

    it('drops the chip once a move puts the node into a loop; undo brings it back', () => {
        const store = mount(source);
        store.run((h) => h.actions.moveNodes([{ nodeId: 'o', parentId: 'loop', position: { x: 20, y: 60 } }], 'o'));
        expect(store.node('o')?.parentNode).toBe('loop');
        expect(ghostChip(store.node('o'))).toBe(false);

        store.run((h) => h.history.undo());
        expect(store.node('o')?.parentNode).toBeUndefined();
        expect(ghostChip(store.node('o'))).toBe(true);
    });
});

// ── Drag gesture history ─────────────────────────────────────────────────

describe('WorkflowDesignerContext — multi-selection drop history', () => {
    it('merges the level change with the drag into one undo step when grabbed on a later node', () => {
        const store = mount(workflow([
            { id: 'loop', nodeType: forEachDescriptor.id, position: { x: 400, y: 0 } },
            { id: 'a', nodeType: plainDescriptor.id, position: { x: 0, y: 0 } },
            { id: 'b', nodeType: plainDescriptor.id, position: { x: 0, y: 100 } },
        ]));
        // ReactFlow emits a drag's position changes in node-array order
        // (getDragItems) — `a` first although the user grabbed `b`.
        store.run((h) => h.actions.applyNodeChanges([
            { id: 'a', type: 'position', position: { x: 10, y: 10 }, dragging: true },
            { id: 'b', type: 'position', position: { x: 420, y: 60 }, dragging: true },
        ]));
        expect(store.get().flags.pastDepth).toBe(1);

        // The drop: `b` lands inside the loop (onNodeDragStop's dragged list
        // has the same array order as the position changes).
        const dragged = store.get().nodes.filter((n) => n.id === 'a' || n.id === 'b');
        const grabbed = dragged.find((n) => n.id === 'b');
        if (!grabbed) throw new Error('grabbed node missing');
        store.run((h) => h.actions.moveNodes(
            [
                { nodeId: 'a', parentId: undefined, position: { x: 10, y: 10 } },
                { nodeId: 'b', parentId: 'loop', position: { x: 20, y: 60 } },
            ],
            dragGestureNodeId(dragged, grabbed),
        ));
        expect(store.node('b')?.parentNode).toBe('loop');
        expect(store.get().flags.pastDepth).toBe(1);

        store.run((h) => h.history.undo());
        expect(store.node('a')?.position).toEqual({ x: 0, y: 0 });
        expect(store.node('b')?.position).toEqual({ x: 0, y: 100 });
        expect(store.node('b')?.parentNode).toBeUndefined();
    });
});
