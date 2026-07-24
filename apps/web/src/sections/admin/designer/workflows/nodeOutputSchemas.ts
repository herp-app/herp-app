import type { Edge, Node } from 'reactflow';
import type { IField, IFieldDocument, ISchema } from 'herp-types';
import type { WorkflowNodeData } from './workflowTypes';
import { parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import {
    ASK_USER_NODE_TYPE_ID,
    CREATE_DATA_NODE_TYPE_ID,
    FETCH_LIST_NODE_TYPE_ID,
    FETCH_NODE_TYPE_ID,
    FOREACH_NODE_TYPE_ID,
    UPDATE_DATA_NODE_TYPE_ID,
    contentReferenceBinding,
    elementFieldOf,
    entityBindingOf,
    fieldAtContextPath,
    parseSingleContextExpression,
    upstreamNodesByDistance,
    upstreamVariablesKeys,
} from './workflowMapping';

/**
 * THE single source of a node's design-time output shape. Every consumer
 * derives from the same nested `ISchema`:
 *   - the context publisher publishes it for the pill picker,
 *   - the conditions builder flattens it into typed path options.
 * Node types whose real output depends on their configuration register ONE
 * resolver here (entity bindings, form blobs) instead of growing parallel
 * special cases per consumer.
 */

const BUNDLE = 'Bundle.60225c7f7b6d3248e45a5f00';

/** Everything an output-schema resolver may consult at design time. */
export interface IOutputResolverHelpers {
    /** Entity field schemas by "bundle/entity" (see useEntitySchemas). */
    entitySchemas: Record<string, ISchema>;
}

/** Document field wrapping a sub-schema under a node's output key. */
function documentField(nodeId: string, name: string, label: string, fields: ISchema): IFieldDocument {
    return {
        _hid: `workflowDesignerContext.nodes.${nodeId}.${name}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'document',
        name,
        label,
        optional: true,
        fields,
    };
}

/** Synthetic `_hid` field of a content record — hid-typed with the entity's
 *  content type, so reference inputs (e.g. a customer's address field)
 *  accept it through the picker's compatibility gate. */
function hidField(binding: { bundle: string; entity: string }): IField {
    return {
        _hid: `workflowDesignerContext.content.${binding.bundle}.${binding.entity}._hid`,
        type: 'field',
        bundle: BUNDLE,
        fieldType: 'hid',
        idType: `Content__${binding.bundle}__${binding.entity}`,
        name: '_hid',
        label: 'Hid',
        optional: true,
    } as IField;
}

/** The system fields every content record carries besides its entity fields
 *  (ContentSchema injects them at runtime). createdBy/updatedBy are typed as
 *  user hids so they pass the reference gating of user inputs (e.g. the
 *  Navigate node's `user`). */
function contentSystemFields(): ISchema {
    const systemField = (name: string, fieldType: string, label: string, extra: Record<string, unknown> = {}): IField => ({
        _hid: `workflowDesignerContext.content.system.${name}`,
        type: 'field',
        bundle: BUNDLE,
        fieldType,
        name,
        label,
        optional: true,
        ...extra,
    } as IField);
    return {
        createdBy: systemField('createdBy', 'hid', 'Created by', { idType: 'Content__system__users' }),
        createdAt: systemField('createdAt', 'date', 'Created at'),
        updatedBy: systemField('updatedBy', 'hid', 'Updated by', { idType: 'Content__system__users' }),
        updatedAt: systemField('updatedAt', 'date', 'Updated at'),
    };
}

/** Entity fields plus the record's `_hid` and system fields — the shape a
 *  fetched/created record actually carries. */
function contentFields(fields: ISchema, binding: { bundle: string; entity: string }): ISchema {
    return { _hid: hidField(binding), ...fields, ...contentSystemFields() };
}

/** Reference fields gain the referenced entity's schema as embedded
 *  `fields` while the node's populateLevel allows — mirrors the runtime
 *  populate, so consumers can path into referenced records. */
function expandReferences(fields: ISchema, helpers: IOutputResolverHelpers, referenceDepth: number): ISchema {
    if (referenceDepth <= 0) return fields;
    const out: ISchema = {};
    for (const [key, field] of Object.entries(fields)) {
        if (!field || typeof field !== 'object') continue;
        const sub = (field as IField & { fields?: ISchema }).fields;
        if ((field.fieldType === 'document' || field.fieldType === 'block') && sub && typeof sub === 'object') {
            out[key] = { ...field, fields: expandReferences(sub, helpers, referenceDepth) } as IField;
            continue;
        }
        if (field.fieldType === 'reference') {
            const target = contentReferenceBinding(field);
            const schema = target ? helpers.entitySchemas[`${target.bundle}/${target.entity}`] : undefined;
            if (schema) {
                out[key] = {
                    ...field,
                    fields: expandReferences(contentFields(schema, target as { bundle: string; entity: string }), helpers, referenceDepth - 1),
                } as unknown as IField;
                continue;
            }
        }
        out[key] = field;
    }
    return out;
}

/** The bound entity's field schema of a node — with the record `_hid` and
 *  references expanded to the node's populateLevel — undefined until both
 *  the binding and the fetched schema are available. */
function boundEntityFields(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers): ISchema | undefined {
    const binding = entityBindingOf(node);
    const fields = binding ? helpers.entitySchemas[`${binding.bundle}/${binding.entity}`] : undefined;
    if (!binding || !fields || Object.keys(fields).length === 0) return undefined;
    const populateLevel = (node.data.config as { populateLevel?: unknown }).populateLevel;
    const referenceDepth = typeof populateLevel === 'number' && populateLevel > 0 ? populateLevel : 0;
    const withHid = contentFields(fields, binding);
    return referenceDepth > 0 ? expandReferences(withHid, helpers, referenceDepth) : withHid;
}

/** `content` output carrying the bound entity's record shape. */
function contentOutputResolver(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers): ISchema | undefined {
    const fields = boundEntityFields(node, helpers);
    return fields ? { content: documentField(node.id, 'content', 'Content', fields) } : undefined;
}

/**
 * Design-time output-schema resolvers by node type: each returns the fields
 * to merge OVER the descriptor's declared output schema (undefined = nothing
 * derivable, declared schema stands).
 */
const NODE_OUTPUT_RESOLVERS: Record<string, (node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers) => ISchema | undefined> = {
    // Fetch / Create / Update: `content` carries the record's shape.
    [FETCH_NODE_TYPE_ID]: contentOutputResolver,
    [CREATE_DATA_NODE_TYPE_ID]: contentOutputResolver,
    [UPDATE_DATA_NODE_TYPE_ID]: contentOutputResolver,
    // Fetch list: `items` becomes a list of entity documents.
    [FETCH_LIST_NODE_TYPE_ID]: (node, helpers) => {
        const fields = boundEntityFields(node, helpers);
        if (!fields) return undefined;
        const items: IField = {
            _hid: `workflowDesignerContext.nodes.${node.id}.items`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'multiple',
            name: 'items',
            label: 'Items',
            optional: true,
            items: documentField(node.id, 'item', 'Item', fields) as IField,
        } as IField;
        return { items };
    },
    // Ask user: `values` carries the inline form's structure.
    [ASK_USER_NODE_TYPE_ID]: (node) => {
        const parsed = parseWorkflowUserForm(node.data.config.formSchema);
        let formFields: ISchema = {};
        try {
            formFields = parsed ? workflowUserFormSchema(parsed) : {};
        } catch {
            return undefined; // broken blob — declared schema stands
        }
        if (Object.keys(formFields).length === 0) return undefined;
        return { values: documentField(node.id, 'values', 'Submitted values', formFields) };
    },
};

/** The keys a node publishes to `nodes.<id>` at runtime — freeform nodes
 *  without a declared schema republish their resolved inputs 1:1. */
export function nodePublishedOutputKeys(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    const declared = node.data.descriptor.outputSchema;
    if (declared && Object.keys(declared).length > 0) return Object.keys(declared);
    if (!node.data.descriptor.freeformInputs) return [];
    return Object.keys(node.data.inputs);
}

/** Output fields a node publishes under `nodes.<id>`: the descriptor's
 *  declared output schema, refined by the node type's output resolver
 *  (entity/form-derived shapes); freeform nodes without a declared schema
 *  (Value/Debug/Variables) mirror their input keys as `unknown` fields. */
export function nodeOutputFields(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers): ISchema {
    const declared = node.data.descriptor.outputSchema;
    if (declared && Object.keys(declared).length > 0) {
        const resolved = NODE_OUTPUT_RESOLVERS[node.data.descriptor.id]?.(node, helpers);
        return resolved ? { ...declared, ...resolved } : declared;
    }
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

/** The `nodes` context schema for a scope: one document field per UPSTREAM
 *  node (ordered nearest-first — object key order is the picker's display
 *  order), carrying that node's resolved output fields. Shared by the
 *  context publisher and the loop-item derivation below. */
export function nodesContextSchema(
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'data'>>,
    upstream: string[],
    helpers: IOutputResolverHelpers,
): ISchema {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    const schema: ISchema = {};
    for (const id of upstream) {
        const node = byId.get(id);
        if (!node) continue;
        schema[id] = {
            _hid: `workflowDesignerContext.nodes.${node.id}`,
            type: 'field',
            bundle: BUNDLE,
            fieldType: 'document',
            name: node.id,
            label: node.data.label ?? node.data.descriptor.label,
            optional: true,
            fields: nodeOutputFields(node, helpers),
        } as IField;
    }
    return schema;
}

/**
 * The ELEMENT schema of a ForEach container's `items` input — resolved when
 * the input is exactly one context pill pointing at a typed list (e.g. a
 * fetch list's `items`), evaluated in the CONTAINER's own scope. Undefined
 * for While containers, computed/mixed expressions and untyped sources.
 * Feeds `loop.item` in the pill picker AND the conditions path options.
 */
export function loopItemElement(
    container: Pick<Node<WorkflowNodeData>, 'id' | 'parentNode' | 'data'>,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode' | 'data'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    helpers: IOutputResolverHelpers,
): IField | undefined {
    if (container.data.descriptor.id !== FOREACH_NODE_TYPE_ID) return undefined;
    const binding = parseSingleContextExpression(container.data.inputs.items);
    if (!binding) return undefined;
    let sourceSchema: ISchema | undefined;
    if (binding.contextKey === 'nodes') {
        const upstream = upstreamNodesByDistance(container.id, nodes, edges);
        sourceSchema = nodesContextSchema(nodes, upstream, helpers);
    } else if (binding.contextKey === 'trigger') {
        sourceSchema = nodes.find((node) => node.data.descriptor.trigger)?.data.descriptor.outputSchema;
    }
    return sourceSchema ? elementFieldOf(fieldAtContextPath(sourceSchema, binding.path)) : undefined;
}

export interface PublishedOutputField {
    key: string;
    fieldType?: string;
}

/** Flat `a.b.c` key/type pairs of a nested output schema — the conditions
 *  builder's view, DERIVED from the same nested shape the picker shows.
 *  Documents and blocks descend; `multiple` stays a single path (per-element
 *  paths make no sense in a condition); reference fields descend only when
 *  the resolver embedded target `fields` (populateLevel). */
export function flattenOutputSchema(schema: ISchema, maxDepth = 6): PublishedOutputField[] {
    const out: PublishedOutputField[] = [];
    const walk = (fields: ISchema, prefix: string, depth: number) => {
        for (const [key, field] of Object.entries(fields)) {
            if (!field || typeof field !== 'object' || typeof field.fieldType !== 'string') continue;
            const path = prefix ? `${prefix}.${key}` : key;
            const sub = (field as IField & { fields?: ISchema }).fields;
            const expandable = field.fieldType !== 'multiple' && depth > 1
                && !!sub && typeof sub === 'object'
                && ['document', 'block', 'reference'].includes(field.fieldType);
            // A resolved TOP-LEVEL container (content/values) is replaced by
            // its children — a condition/pill on the whole record is noise;
            // deeper parents stay pickable alongside their children.
            if (!(prefix === '' && expandable)) {
                out.push({ key: path, fieldType: field.fieldType });
            }
            if (expandable) walk(sub as ISchema, path, depth - 1);
        }
    };
    walk(schema, '', maxDepth);
    return out;
}

/** Key + type pairs a node publishes to `nodes.<id>` — flat view of
 *  {@link nodeOutputFields} (shared by the condition path options). */
export function nodePublishedOutputFields(
    node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>,
    entitySchemas?: Record<string, ISchema>,
): PublishedOutputField[] {
    const declared = node.data.descriptor.outputSchema;
    if (!declared || Object.keys(declared).length === 0) {
        // Freeform-mirrored input keys stay UNTYPED — their value shape is
        // authored, the conditions builder treats them generically.
        if (!node.data.descriptor.freeformInputs) return [];
        return Object.keys(node.data.inputs).map((key) => ({ key }));
    }
    return flattenOutputSchema(nodeOutputFields(node, { entitySchemas: entitySchemas ?? {} }));
}

// ── Conditions path options ──────────────────────────────────────────

export interface ConditionFieldOption {
    path: string;
    label: string;
    group: string;
    fieldType?: string;
}

/** Static `workflow.*` job-meta paths (what the runtime job context seeds). */
const WORKFLOW_META_PATHS = ['name', 'label', 'hid', 'startedAt'] as const;

/** Convenience `currentUser.*` subpaths — the group accepts ANY subpath (the
 *  builder's field side is freeSolo), these are just the common offers. */
const CURRENT_USER_PATHS = ['_hid', 'username', 'email', 'realName'] as const;

/**
 * Grouped context-path options for a node's conditions builder — everything
 * the engine's evaluation snapshot exposes for THIS node at runtime:
 * `trigger.*` from the trigger node's output schema, `nodes.<id>.*` for
 * UPSTREAM nodes only (loop-scope aware via upstreamNodesByDistance),
 * `vars.*` from upstream Variables nodes, the static `workflow.*` job meta,
 * `loop.*` while the node lives inside a container, and `currentUser` with
 * free subpaths. The options are offers, not a whitelist — the builder's
 * field side stays freeSolo (arbitrary paths and `{{…}}` computed keys).
 */
export function conditionFieldOptions(
    nodeId: string,
    nodes: Array<Pick<Node<WorkflowNodeData>, 'id' | 'parentNode' | 'data'>>,
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    /** Entity field schemas by "bundle/entity" (see useEntitySchemas). */
    entitySchemas?: Record<string, ISchema>,
): ConditionFieldOption[] {
    const option = (group: string, path: string, fieldType?: string): ConditionFieldOption =>
        ({ path, label: path, group, ...(fieldType !== undefined ? { fieldType } : {}) });
    const options: ConditionFieldOption[] = [];

    const trigger = nodes.find((node) => node.data.descriptor.trigger);
    for (const [key, field] of Object.entries(trigger?.data.descriptor.outputSchema ?? {})) {
        options.push(option('trigger', `trigger.${key}`, field.fieldType));
    }

    // Container-aware: a loop child sees its sibling predecessors plus
    // everything upstream of the container (= its runtime child scope).
    // Ordered nearest-first — same order the pill picker shows.
    const upstream = upstreamNodesByDistance(nodeId, nodes, edges);
    const byId = new Map(nodes.map((node) => [node.id, node]));
    for (const id of upstream) {
        const node = byId.get(id);
        if (!node) continue;
        for (const { key, fieldType } of nodePublishedOutputFields(node, entitySchemas)) {
            options.push(option('nodes', `nodes.${node.id}.${key}`, fieldType));
        }
    }

    // Variable value shapes are up to the author — untyped on purpose.
    for (const key of upstreamVariablesKeys(nodes, new Set(upstream))) {
        options.push(option('vars', `vars.${key}`));
    }

    for (const key of WORKFLOW_META_PATHS) {
        options.push(option('workflow', `workflow.${key}`, 'string'));
    }

    // Loop scope: exists at runtime exactly while the node is a container
    // child; `item` only inside a ForEach. When the container's items pill
    // points at a typed list, the ELEMENT schema expands into typed
    // `loop.item.<field>` paths (same derivation the pill picker uses).
    const self = nodes.find((node) => node.id === nodeId);
    const parent = self?.parentNode ? nodes.find((node) => node.id === self.parentNode) : undefined;
    if (parent) {
        if (parent.data.descriptor.id === FOREACH_NODE_TYPE_ID) {
            const element = loopItemElement(parent, nodes, edges, { entitySchemas: entitySchemas ?? {} });
            options.push(option('loop', 'loop.item', element?.fieldType));
            if (element) {
                for (const { key, fieldType } of flattenOutputSchema({ item: element })) {
                    if (key === 'item') continue; // the bare path is already offered
                    options.push(option('loop', `loop.${key}`, fieldType));
                }
            }
        }
        options.push(option('loop', 'loop.index', 'number'));
    }

    options.push(option('currentUser', 'currentUser'));
    for (const key of CURRENT_USER_PATHS) {
        options.push(option('currentUser', `currentUser.${key}`));
    }

    // count() twins: every LIST-typed path additionally offers its item
    // count as a COMPUTED KEY (the engine resolves `{{context(...;;count)}}`
    // keys through the expression transform) — number-typed, so the builder
    // hands out the numeric operators/editor. Inserted right after their
    // source path to keep the Autocomplete's group contiguity.
    const withCounts: ConditionFieldOption[] = [];
    for (const entry of options) {
        withCounts.push(entry);
        if (entry.fieldType !== 'multiple') continue;
        const dot = entry.path.indexOf('.');
        if (dot <= 0) continue;
        withCounts.push({
            path: `{{context(${entry.path.slice(0, dot)}:${entry.path.slice(dot + 1)};;count)}}`,
            label: `count(${entry.path})`,
            group: entry.group,
            fieldType: 'number',
        });
    }
    return withCounts;
}
