import type { IField, IFieldDocument, ISchema, IValues } from 'herp-types';
import type { Node } from 'reactflow';
import type { WorkflowNodeData } from './workflowTypes';
import { useEffect, useMemo, useRef } from 'react';
import { isEqual } from 'lodash';
import { useQueries } from '@tanstack/react-query';
import { parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import { usePublishContext } from '../../../../app/dataContext/usePublishContext';
import {
    useWorkflowEdges,
    useWorkflowMeta,
    useWorkflowNodes,
    useWorkflowSelectedNodeId,
} from './WorkflowDesignerContext';
import {
    ASK_USER_NODE_TYPE_ID,
    FETCH_LIST_NODE_TYPE_ID,
    FETCH_NODE_TYPE_ID,
    FOREACH_NODE_TYPE_ID,
    entityBindingOf,
    nodePublishedOutputKeys,
    upstreamNodeIdsScoped,
    upstreamVariablesKeys,
} from './workflowMapping';
import {
    workflowInfoContext,
    workflowLoopContext,
    workflowNodesContext,
    workflowTriggerContext,
    workflowVarsContext,
} from './workflowContracts';

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

const EMPTY_VALUES: IValues = { _hid: '' };

function stringField(name: string, label: string): IField {
    return {
        _hid: `workflowDesignerContext.${name}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'string',
        name,
        label,
        optional: true,
    };
}

function loopField(name: string, fieldType: string, label: string): IField {
    return {
        _hid: `workflowDesignerContext.loop.${name}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType,
        name,
        label,
        optional: true,
    };
}

/** Entity field schemas by "bundle/entity" — the pill-picker expansion of
 *  fetch outputs. */
type EntitySchemaMap = Record<string, ISchema>;

function entitySchemaKey(binding: { bundle: string; entity: string }): string {
    return `${binding.bundle}/${binding.entity}`;
}

/** Output fields a node publishes under `nodes.<id>`: the descriptor's
 *  declared output schema when present; freeform nodes without one
 *  (Value/Debug/Variables) republish their resolved inputs 1:1 as outputs
 *  at runtime — mirror the design-time input keys as `unknown` fields so
 *  downstream pills can pick them (keys via the shared
 *  nodePublishedOutputKeys, also used by the conditions path options). */
function nodeOutputFields(node: Node<WorkflowNodeData>, entitySchemas: EntitySchemaMap): ISchema {
    const declared = node.data.descriptor.outputSchema;
    // Fetch nodes: expose the bound entity's fields — `content` (single)
    // resp. `items` (list) become document fields carrying the entity
    // schema, so the pill picker offers `content.<field>` instead of one
    // opaque unknown.
    if (declared && (node.data.descriptor.id === FETCH_NODE_TYPE_ID || node.data.descriptor.id === FETCH_LIST_NODE_TYPE_ID)) {
        const binding = entityBindingOf(node);
        const fields = binding ? entitySchemas[entitySchemaKey(binding)] : undefined;
        if (fields && Object.keys(fields).length > 0) {
            if (node.data.descriptor.id === FETCH_NODE_TYPE_ID) {
                const content: IFieldDocument = {
                    _hid: `workflowDesignerContext.nodes.${node.id}.content`,
                    type: 'field',
                    bundle: BUNDLE,
                    fieldType: 'document',
                    name: 'content',
                    label: 'Content',
                    optional: true,
                    fields,
                };
                return { ...declared, content };
            }
            const items: IField = {
                _hid: `workflowDesignerContext.nodes.${node.id}.items`,
                type: 'field',
                bundle: BUNDLE,
                fieldType: 'multiple',
                name: 'items',
                label: 'Items',
                optional: true,
                items: {
                    _hid: `workflowDesignerContext.nodes.${node.id}.items.item`,
                    type: 'field',
                    bundle: BUNDLE,
                    fieldType: 'document',
                    name: 'item',
                    label: 'Item',
                    optional: true,
                    fields,
                } as IField,
            } as IField;
            return { ...declared, items };
        }
    }
    // Ask-user nodes: expose the inline form's structure — `values` becomes
    // a document field with the form fields as sub-fields, so the pill
    // picker offers `values.<field>` instead of one opaque blob.
    if (node.data.descriptor.id === ASK_USER_NODE_TYPE_ID && declared) {
        const parsed = parseWorkflowUserForm(node.data.config.formSchema);
        const formFields = parsed ? workflowUserFormSchema(parsed) : {};
        if (Object.keys(formFields).length > 0) {
            const values: IFieldDocument = {
                _hid: `workflowDesignerContext.nodes.${node.id}.values`,
                type: 'field',
                bundle: BUNDLE,
                fieldType: 'document',
                name: 'values',
                label: 'Submitted values',
                optional: true,
                fields: formFields,
            };
            return { ...declared, values };
        }
    }
    if (declared && Object.keys(declared).length > 0) return declared;
    const fields: ISchema = {};
    for (const key of nodePublishedOutputKeys(node)) {
        fields[key] = {
            _hid: `workflowDesignerContext.nodes.${node.id}.${key}`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'unknown',
            name: key,
            label: key,
            optional: true,
        };
    }
    return fields;
}

/** `nodes` schema: one document field per UPSTREAM node of the selected
 *  node, carrying that node type's declared output schema. */
function buildNodesSchema(nodes: Node<WorkflowNodeData>[], upstream: Set<string>, entitySchemas: EntitySchemaMap): ISchema {
    const schema: ISchema = {};
    for (const node of nodes) {
        if (!upstream.has(node.id)) continue;
        const field: IField & { fields: ISchema } = {
            _hid: `workflowDesignerContext.nodes.${node.id}`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'document',
            name: node.id,
            label: node.data.label ?? node.data.descriptor.label,
            optional: true,
            fields: nodeOutputFields(node, entitySchemas),
        };
        schema[node.id] = field;
    }
    return schema;
}

/** `vars` schema: the union of the input keys of all upstream Variables
 *  nodes (shared upstreamVariablesKeys, also used by the conditions path
 *  options) — each declared as an `unknown` field (value shape is up to the
 *  author). */
function buildVarsSchema(nodes: Node<WorkflowNodeData>[], upstream: Set<string>): ISchema {
    const schema: ISchema = {};
    for (const key of upstreamVariablesKeys(nodes, upstream)) {
        schema[key] = {
            _hid: `workflowDesignerContext.vars.${key}`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'unknown',
            name: key,
            label: key,
            optional: true,
        };
    }
    return schema;
}

/**
 * Publishes the design-time workflow context into the designer's
 * DataContext scope so the pill picker (which reads the merged context via
 * `useMergedDataContext`) offers real keys:
 *   - `trigger`:  output schema of the workflow's (first) trigger node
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

    const triggerSchema = useMemo<ISchema>(() => {
        const trigger = nodes.find((node) => node.data.descriptor.trigger);
        return trigger?.data.descriptor.outputSchema ?? {};
    }, [nodes]);

    // Container-aware: a child of a loop sees its sibling predecessors plus
    // everything upstream of the container (= its runtime child scope).
    const upstream = useMemo<Set<string>>(
        () => (selectedNodeId ? upstreamNodeIdsScoped(selectedNodeId, nodes, edges) : new Set<string>()),
        [selectedNodeId, nodes, edges],
    );

    // Loop scope pills: published ONLY while the selected node lives inside a
    // container — the pickable `loop` keys exist at runtime exactly there.
    const selectedParent = useMemo<Node<WorkflowNodeData> | undefined>(() => {
        const selected = selectedNodeId ? nodes.find((node) => node.id === selectedNodeId) : undefined;
        return selected?.parentNode ? nodes.find((node) => node.id === selected.parentNode) : undefined;
    }, [selectedNodeId, nodes]);

    const loopSchema = useMemo<ISchema>(() => {
        if (!selectedParent) return {};
        const fields: ISchema = { index: loopField('index', 'number', 'Iteration index') };
        if (selectedParent.data.descriptor.id === FOREACH_NODE_TYPE_ID) {
            fields.item = loopField('item', 'unknown', 'Current item');
        }
        return fields;
    }, [selectedParent]);

    // Entity schemas of the fetch nodes' bundle/entity bindings — fetched
    // once per distinct binding (react-query cached) so the pill picker can
    // offer the entity fields under `content` / `items`.
    const bindings = useMemo(() => {
        const seen = new Map<string, { bundle: string; entity: string }>();
        for (const node of nodes) {
            const id = node.data.descriptor.id;
            if (id !== FETCH_NODE_TYPE_ID && id !== FETCH_LIST_NODE_TYPE_ID) continue;
            const binding = entityBindingOf(node);
            if (binding) seen.set(entitySchemaKey(binding), binding);
        }
        return Array.from(seen.values());
    }, [nodes]);
    const entityQueries = useQueries({
        queries: bindings.map((binding) => ({
            queryKey: [`/entities/${binding.bundle}/${binding.entity}`],
            staleTime: 1000 * 60 * 5,
        })),
    });
    // Deep-equal stabilized: useQueries returns a fresh array every render —
    // without the ref the schema objects would be rebuilt (new identities)
    // each render and the publish effect would loop.
    const entitySchemasRaw = useMemo<EntitySchemaMap>(() => {
        const map: EntitySchemaMap = {};
        bindings.forEach((binding, index) => {
            const entity = entityQueries[index]?.data as { fields?: Record<string, unknown> } | undefined;
            if (!entity?.fields) return;
            const fields: ISchema = {};
            for (const [name, definition] of Object.entries(entity.fields)) {
                // Unpopulated references stay hid strings — only embedded
                // field definitions are usable for the picker.
                if (definition && typeof definition === 'object' && typeof (definition as IField).fieldType === 'string') {
                    fields[name] = definition as IField;
                }
            }
            if (Object.keys(fields).length > 0) map[entitySchemaKey(binding)] = fields;
        });
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bindings, ...entityQueries.map((query) => query.data)]);
    const entitySchemasRef = useRef<EntitySchemaMap>(entitySchemasRaw);
    if (!isEqual(entitySchemasRef.current, entitySchemasRaw)) {
        entitySchemasRef.current = entitySchemasRaw;
    }
    const entitySchemas = entitySchemasRef.current;

    const nodesSchema = useMemo<ISchema>(() => buildNodesSchema(nodes, upstream, entitySchemas), [nodes, upstream, entitySchemas]);
    const varsSchema = useMemo<ISchema>(() => buildVarsSchema(nodes, upstream), [nodes, upstream]);

    const workflowSchema = useMemo<ISchema>(() => ({
        name: stringField('name', 'Workflow name'),
        label: stringField('label', 'Workflow label'),
        hid: stringField('hid', 'Workflow hid'),
        startedAt: stringField('startedAt', 'Job started at'),
    }), []);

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
