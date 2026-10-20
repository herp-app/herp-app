import type { IField, IFieldDocument, ISchema, IValues } from 'herp-types';
import type { Node } from 'reactflow';
import type { WorkflowNodeData } from './workflowTypes';
import { useEffect, useMemo } from 'react';
import { usePublishContext } from '../../../../app/dataContext/usePublishContext';
import {
    useWorkflowEdges,
    useWorkflowMeta,
    useWorkflowNodes,
    useWorkflowSelectedNodeId,
} from './WorkflowDesignerContext';
import { upstreamNodesByDistance, upstreamVariablesKeys } from './workflowMapping';
import { nodeTypeBehavior } from './nodeTypeBehaviors';
import { loopItemElement, nodesContextSchema, triggerOutputFields } from './nodeOutputSchemas';
import useEntitySchemas from './useEntitySchemas';
import { syntheticField } from './utils/syntheticFields';
import {
    workflowInfoContext,
    workflowLoopContext,
    workflowNodesContext,
    workflowTriggerContext,
    workflowVarsContext,
} from './workflowContracts';
import { WORKFLOW_JOB_META_PATHS } from 'herp-types';

/**
 * @file Schema-only publisher of the workflow designer's design-time context (trigger outputs
 * incl. the Scan trigger's typed payload, upstream node outputs, vars, workflow meta, loop scope)
 * for the pill picker.
 */

const EMPTY_VALUES: IValues = { _hid: '' };

function stringField(name: string, label: string): IField {
    return syntheticField(`workflowDesignerContext.${name}`, name, 'string', label);
}

function loopField(name: string, fieldType: string, label: string): IField {
    return syntheticField(`workflowDesignerContext.loop.${name}`, name, fieldType, label);
}

/** `vars` schema: the union of the input keys of all upstream Variables
 *  nodes (shared upstreamVariablesKeys, also used by the conditions path
 *  options) — each declared as an `unknown` field (value shape is up to the
 *  author). */
function buildVarsSchema(nodes: Node<WorkflowNodeData>[], upstream: string[]): ISchema {
    const schema: ISchema = {};
    for (const key of upstreamVariablesKeys(nodes, new Set(upstream))) {
        schema[key] = syntheticField(`workflowDesignerContext.vars.${key}`, key, 'unknown', key);
    }
    return schema;
}

/**
 * Publishes the design-time workflow context into the designer's
 * DataContext scope so the pill picker (which reads the merged context via
 * `useMergedDataContext`) offers real keys:
 *   - `trigger`:  output schema of the workflow's (first) trigger node,
 *                 refined by its type's resolver (Scan trigger payload)
 *   - `nodes`:    output schemas of the selected node's upstream nodes
 *   - `vars`:     keys assigned by upstream Variables nodes
 *   - `workflow`: static job metadata (name, label, hid, startedAt)
 * Values stay empty — this is a schema-only publisher (see
 * HostContextPublisher for the pattern).
 */
export default function WorkflowContextPublisher() {
    const nodes = useWorkflowNodes();
    const edges = useWorkflowEdges();
    const meta = useWorkflowMeta();
    const selectedNodeId = useWorkflowSelectedNodeId();

    const { setContext: setTrigger, clear: clearTrigger } = usePublishContext(workflowTriggerContext);
    const { setContext: setNodes, clear: clearNodes } = usePublishContext(workflowNodesContext);
    const { setContext: setVars, clear: clearVars } = usePublishContext(workflowVarsContext);
    const { setContext: setWorkflow, clear: clearWorkflow } = usePublishContext(workflowInfoContext);
    const { setContext: setLoop, clear: clearLoop } = usePublishContext(workflowLoopContext);

    // Container-aware: a child of a loop sees its sibling predecessors plus
    // everything upstream of the container (= its runtime child scope).
    // Ordered nearest-first — drives the picker's node order.
    const upstream = useMemo<string[]>(
        () => (selectedNodeId ? upstreamNodesByDistance(selectedNodeId, nodes, edges) : []),
        [selectedNodeId, nodes, edges],
    );

    // Loop scope pills: published ONLY while the selected node lives inside a
    // container — the pickable `loop` keys exist at runtime exactly there.
    const selectedParent = useMemo<Node<WorkflowNodeData> | undefined>(() => {
        const selected = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : undefined;
        return selected?.parentNode ? nodes.find((node) => node.id === selected.parentNode) : undefined;
    }, [selectedNodeId, nodes]);

    // Entity schemas of the fetch nodes' bundle/entity bindings (shared
    // hook, deep-equal stabilized) — the pill picker offers the entity
    // fields under `content` / `items`.
    const entitySchemas = useEntitySchemas(nodes);

    // Trigger outputs, refined by the trigger type's resolver (the Scan
    // trigger's `data` is typed by its payload form).
    const triggerSchema = useMemo<ISchema>(
        () => triggerOutputFields(nodes.find((node) => node.data.descriptor.trigger), { entitySchemas }),
        [nodes, entitySchemas],
    );
    const nodesSchema = useMemo<ISchema>(() => nodesContextSchema(nodes, upstream, { entitySchemas }), [nodes, upstream, entitySchemas]);
    const varsSchema = useMemo<ISchema>(() => buildVarsSchema(nodes, upstream), [nodes, upstream]);

    // Loop scope pills (published only inside a container): `loop.item` gets
    // its ELEMENT schema when the container's `items` input is exactly one
    // context pill pointing at a typed list — e.g. a fetch list's `items`
    // resolves to the entity document, so `loop.item.<field>` is pickable.
    const loopSchema = useMemo<ISchema>(() => {
        if (!selectedParent) return {};
        const fields: ISchema = { index: loopField('index', 'number', 'Iteration index') };
        if (nodeTypeBehavior(selectedParent.data.descriptor.id).loopItemSource) {
            // Shared derivation with the conditions path options.
            const element = loopItemElement(selectedParent, nodes, edges, { entitySchemas });
            fields.item = element
                ? { ...element, _hid: 'workflowDesignerContext.loop.item', name: 'item', label: 'Current item', optional: true } as IField
                : loopField('item', 'unknown', 'Current item');
        }
        return fields;
    }, [selectedParent, nodes, edges, entitySchemas]);

    // `satisfies` pins the published keys to the SHARED meta-path list — the
    // engine seeds the same keys (WorkflowTriggerService), so adding one
    // there breaks the build here until the picker follows.
    const workflowSchema = useMemo<ISchema>(() => ({
        name: stringField('name', 'Workflow name'),
        label: stringField('label', 'Workflow label'),
        hid: stringField('hid', 'Workflow hid'),
        startedAt: stringField('startedAt', 'Job started at'),
    } satisfies Record<(typeof WORKFLOW_JOB_META_PATHS)[number], IField>), []);

    // Design-time values for the workflow key — known meta makes the pill
    // preview meaningful; startedAt only exists at runtime.
    const workflowValues = useMemo<IValues>(() => ({
        _hid: '',
        ...(typeof meta.name === 'string' ? { name: meta.name } : {}),
        ...(typeof meta.label === 'string' ? { label: meta.label } : {}),
        ...(typeof meta._hid === 'string' ? { hid: meta._hid } : {}),
    }), [meta]);

    useEffect(() => { setTrigger(EMPTY_VALUES, triggerSchema); }, [setTrigger, triggerSchema]);
    useEffect(() => { setNodes(EMPTY_VALUES, nodesSchema); }, [setNodes, nodesSchema]);
    useEffect(() => { setVars(EMPTY_VALUES, varsSchema); }, [setVars, varsSchema]);
    useEffect(() => { setWorkflow(workflowValues, workflowSchema); }, [setWorkflow, workflowValues, workflowSchema]);
    useEffect(() => {
        if (selectedParent) setLoop(EMPTY_VALUES, loopSchema);
        else clearLoop();
    }, [selectedParent, loopSchema, setLoop, clearLoop]);

    // Clear all keys on unmount (setters are stable — runs once).
    useEffect(() => () => {
        clearTrigger();
        clearNodes();
        clearVars();
        clearWorkflow();
        clearLoop();
    }, [clearTrigger, clearNodes, clearVars, clearWorkflow, clearLoop]);

    return null;
}
