import type { Edge, Node } from 'reactflow';
import type { IField, IFieldDocument, ISchema } from 'herp-types';
import type { WorkflowNodeData } from './workflowTypes';
import { WORKFLOW_JOB_META_PATHS, WORKFLOW_NODE_TYPES, contentTypeOf, parseWorkflowUserForm, workflowUserFormSchema } from 'herp-types';
import { isCompositeFieldType } from 'herp-core';
import {
    contentReferenceBinding,
    elementFieldOf,
    enclosingContainerIds,
    entityBindingOf,
    fieldAtContextPath,
    parseSingleContextExpression,
    upstreamNodesByDistance,
    upstreamVariablesKeys,
} from './workflowMapping';
import { nodeTypeBehavior } from './nodeTypeBehaviors';
import { syntheticField } from './utils/syntheticFields';

/**
 * @file Design-time output shapes of workflow nodes (entity-bound records, Ask-user form values,
 * the Scan trigger's typed payload under `trigger.data`, outputs a node's `schema` setting defines
 * via `outputSchemaFrom`) for the pill picker and the conditions builder, plus the conditions path
 * options, the loop-item element derivation and the loop scopes of nested loops (`loop` =
 * innermost, `loops.<containerId>` = every enclosing loop; a While's own conditions read its own
 * pass as the innermost level). Composite fields (measure, dateRange, read from the composite table
 * of herp-types) descend into their parts, so a condition can use range.start.
 */

/**
 * THE single source of a node's design-time output shape. Every consumer
 * derives from the same nested `ISchema`:
 *   - the context publisher publishes it for the pill picker,
 *   - the conditions builder flattens it into typed path options.
 * Node types whose real output depends on their configuration register ONE
 * resolver here (entity bindings, form blobs) instead of growing parallel
 * special cases per consumer.
 */

/** Everything an output-schema resolver may consult at design time. */
export interface IOutputResolverHelpers {
    /** Entity field schemas by "bundle/entity" (see useEntitySchemas). */
    entitySchemas: Record<string, ISchema>;
}

/** Document field wrapping a sub-schema under a node's output key. */
function documentField(nodeId: string, name: string, label: string, fields: ISchema): IFieldDocument {
    return syntheticField(`workflowDesignerContext.nodes.${nodeId}.${name}`, name, 'document', label, { fields }) as IFieldDocument;
}

/** Synthetic `_hid` field of a content record — hid-typed with the entity's
 *  content type, so reference inputs (e.g. a customer's address field)
 *  accept it through the picker's compatibility gate. */
function hidField(binding: { bundle: string; entity: string }): IField {
    return syntheticField(`workflowDesignerContext.content.${binding.bundle}.${binding.entity}._hid`, '_hid', 'hid', 'Hid', {
        idType: contentTypeOf(binding.bundle, binding.entity),
    });
}

/** The system fields every content record carries besides its entity fields
 *  (ContentSchema injects them at runtime). createdBy/updatedBy are typed as
 *  user hids so they pass the reference gating of user inputs (e.g. the
 *  Navigate node's `user`). */
function contentSystemFields(): ISchema {
    const systemField = (name: string, fieldType: string, label: string, extra: Record<string, unknown> = {}): IField =>
        syntheticField(`workflowDesignerContext.content.system.${name}`, name, fieldType, label, extra);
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
        if ((field.fieldType === 'document' || field.fieldType === 'block' || isCompositeFieldType(field.fieldType)) && sub && typeof sub === 'object') {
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

/** The entity fields a clone carries (api cloneContentValues): no backwards references (resolved
 *  at read time, never stored) and no non-optional serials or hids (the create path assigns
 *  them anew). */
function cloneCarriedFields(fields: ISchema): ISchema {
    const out: ISchema = {};
    for (const [name, field] of Object.entries(fields)) {
        if (!field || typeof field !== 'object') continue;
        if (field.fieldType === 'referenceBackwards') continue;
        if ((field.fieldType === 'serial' || field.fieldType === 'hid') && field.optional !== true) continue;
        out[name] = field;
    }
    return out;
}

/** Clone: `content` carries the entity's fields WITHOUT the record `_hid`, system fields and
 *  what the create path assigns (the clone drops them — the record a Create node saves gets its
 *  own), `source` the original record's shape. */
function cloneOutputResolver(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers): ISchema | undefined {
    const binding = entityBindingOf(node);
    const fields = binding ? helpers.entitySchemas[`${binding.bundle}/${binding.entity}`] : undefined;
    if (!binding || !fields || Object.keys(fields).length === 0) return undefined;
    return {
        content: documentField(node.id, 'content', 'Clone', cloneCarriedFields(fields)),
        source: documentField(node.id, 'source', 'Source', contentFields(fields, binding)),
    };
}

/**
 * Design-time output-schema resolvers by node type: each returns the fields
 * to merge OVER the descriptor's declared output schema (undefined = nothing
 * derivable, declared schema stands).
 */
const NODE_OUTPUT_RESOLVERS: Record<string, (node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers) => ISchema | undefined> = {
    // Fetch / Create / Update: `content` carries the record's shape.
    [WORKFLOW_NODE_TYPES.fetch]: contentOutputResolver,
    [WORKFLOW_NODE_TYPES.create]: contentOutputResolver,
    [WORKFLOW_NODE_TYPES.update]: contentOutputResolver,
    // Clone: `content` is the new record's values, `source` the original.
    [WORKFLOW_NODE_TYPES.clone]: cloneOutputResolver,
    // Fetch list: `items` becomes a list of entity documents.
    [WORKFLOW_NODE_TYPES.fetchList]: (node, helpers) => {
        const fields = boundEntityFields(node, helpers);
        if (!fields) return undefined;
        const items = syntheticField(`workflowDesignerContext.nodes.${node.id}.items`, 'items', 'multiple', 'Items', {
            items: documentField(node.id, 'item', 'Item', fields) as IField,
        });
        return { items };
    },
    // Ask user: `values` carries the inline form's structure.
    [WORKFLOW_NODE_TYPES.askUser]: (node) => {
        const formFields = userFormFields(node.data.config.formSchema);
        return formFields ? { values: documentField(node.id, 'values', 'Submitted values', formFields) } : undefined;
    },
    // Scan trigger: `data` carries the payload form's structure (the api
    // validates the scanned payload against exactly this schema).
    [WORKFLOW_NODE_TYPES.triggerScan]: (node) => {
        const formFields = userFormFields(node.data.config.payloadSchema);
        return formFields ? { data: documentField(node.id, 'data', 'Payload', formFields) } : undefined;
    },
};

/** The fields of an inline user form config value (Ask-user `formSchema`,
 *  Scan-trigger `payloadSchema`); undefined when empty, unreadable or
 *  broken — the declared output schema stands then. */
function userFormFields(raw: unknown): ISchema | undefined {
    const parsed = parseWorkflowUserForm(raw);
    if (!parsed) return undefined;
    try {
        const fields = workflowUserFormSchema(parsed);
        return Object.keys(fields).length > 0 ? fields : undefined;
    } catch {
        return undefined;
    }
}

/** Output fields of the workflow's trigger node under `trigger`: the declared
 *  schema refined by the trigger type's resolver (e.g. the Scan trigger's
 *  typed `data`). Unlike {@link nodeOutputFields} no freeform mirroring —
 *  a trigger without declared outputs publishes nothing. */
export function triggerOutputFields(trigger: Pick<Node<WorkflowNodeData>, 'id' | 'data'> | undefined, helpers: IOutputResolverHelpers): ISchema {
    const declared = trigger?.data.descriptor.outputSchema;
    if (!trigger || !declared || Object.keys(declared).length === 0) return {};
    return refinedOutputFields(trigger, declared, helpers);
}

/** Outputs a `schema` setting of the node defines (`outputSchemaFrom`, e.g. an app node's answer
 *  shaped by its output schema): each becomes a document of the configured fields. An empty or
 *  unreadable setting leaves the declared field standing. */
function configuredOutputFields(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>): ISchema {
    const out: ISchema = {};
    const { outputSchemaFrom, outputSchema } = node.data.descriptor;
    for (const [outputKey, configKey] of Object.entries(outputSchemaFrom ?? {})) {
        const fields = userFormFields((node.data.config as Record<string, unknown>)[configKey]);
        if (fields) out[outputKey] = documentField(node.id, outputKey, outputSchema?.[outputKey]?.label ?? outputKey, fields);
    }
    return out;
}

/** The declared output schema refined by the configured outputs and the node type's resolver
 *  (which wins); the declared object itself when nothing refines it. */
function refinedOutputFields(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, declared: ISchema, helpers: IOutputResolverHelpers): ISchema {
    const refined = { ...configuredOutputFields(node), ...NODE_OUTPUT_RESOLVERS[node.data.descriptor.id]?.(node, helpers) };
    return Object.keys(refined).length > 0 ? { ...declared, ...refined } : declared;
}

/** The keys a node publishes to `nodes.<id>` at runtime — freeform nodes
 *  without a declared schema republish their resolved inputs 1:1. */
export function nodePublishedOutputKeys(node: Pick<Node<WorkflowNodeData>, 'data'>): string[] {
    const declared = node.data.descriptor.outputSchema;
    if (declared && Object.keys(declared).length > 0) return Object.keys(declared);
    if (!node.data.descriptor.freeformInputs) return [];
    return Object.keys(node.data.inputs);
}

/** Output fields a node publishes under `nodes.<id>`: the descriptor's
 *  declared output schema, refined by its configured outputs and the node
 *  type's output resolver (entity/form-derived shapes); freeform nodes without a declared schema
 *  (Value/Debug/Variables) mirror their input keys as `unknown` fields. */
export function nodeOutputFields(node: Pick<Node<WorkflowNodeData>, 'id' | 'data'>, helpers: IOutputResolverHelpers): ISchema {
    const declared = node.data.descriptor.outputSchema;
    if (declared && Object.keys(declared).length > 0) return refinedOutputFields(node, declared, helpers);
    const fields: ISchema = {};
    for (const key of nodePublishedOutputKeys(node)) {
        fields[key] = syntheticField(`workflowDesignerContext.nodes.${node.id}.${key}`, key, 'unknown', key);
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
        schema[id] = syntheticField(`workflowDesignerContext.nodes.${node.id}`, node.id, 'document', node.data.label ?? node.data.descriptor.label, {
            fields: nodeOutputFields(node, helpers),
        });
    }
    return schema;
}

type ScopeNode = Pick<Node<WorkflowNodeData>, 'id' | 'parentNode' | 'data'>;

/**
 * The ELEMENT schema of a ForEach container's `items` input — resolved when
 * the input is exactly one context pill pointing at a typed list (e.g. a
 * fetch list's `items`, or an enclosing loop's item field via `loop:` /
 * `loops:`), evaluated in the CONTAINER's own scope. Undefined for While
 * containers, computed/mixed expressions and untyped sources. Feeds
 * `loop.item` / `loops.<id>.item` in the pill picker AND the conditions path
 * options. `visiting` guards the recursion through enclosing loops.
 */
export function loopItemElement(
    container: ScopeNode,
    nodes: ScopeNode[],
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    helpers: IOutputResolverHelpers,
    visiting: ReadonlySet<string> = new Set(),
): IField | undefined {
    if (!nodeTypeBehavior(container.data.descriptor.id).loopItemSource) return undefined;
    if (visiting.has(container.id)) return undefined;
    const binding = parseSingleContextExpression(container.data.inputs.items);
    if (!binding) return undefined;
    let sourceSchema: ISchema | undefined;
    if (binding.contextKey === 'nodes') {
        const upstream = upstreamNodesByDistance(container.id, nodes, edges);
        sourceSchema = nodesContextSchema(nodes, upstream, helpers);
    } else if (binding.contextKey === 'trigger') {
        sourceSchema = triggerOutputFields(nodes.find((node) => node.data.descriptor.trigger), helpers);
    } else if (binding.contextKey === 'loop' || binding.contextKey === 'loops') {
        // A nested ForEach iterating a field of an enclosing loop's item.
        const scope = enclosingLoopScope(container.id, nodes, edges, helpers, new Set([...visiting, container.id]));
        sourceSchema = binding.contextKey === 'loop' ? scope.loop : scope.loops;
    }
    return sourceSchema ? elementFieldOf(fieldAtContextPath(sourceSchema, binding.path)) : undefined;
}

const LOOP_SCOPE_HID = 'workflowDesignerContext.loop';
const LOOPS_SCOPE_HID = 'workflowDesignerContext.loops';

/** The loop containers enclosing a node, OUTERMOST first. */
function enclosingLoopContainers(nodeId: string, nodes: ScopeNode[]): ScopeNode[] {
    const byId = new Map(nodes.map((node) => [node.id, node]));
    return enclosingContainerIds(nodeId, nodes)
        .map((id) => byId.get(id))
        .filter((node): node is ScopeNode => node?.data.descriptor.container === true);
}

/** The iteration state of ONE loop level: `index`, plus `item` for a
 *  ForEach (typed by its items binding when resolvable). */
function loopLevelFields(
    container: ScopeNode,
    nodes: ScopeNode[],
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    helpers: IOutputResolverHelpers,
    hidPrefix: string,
    visiting: ReadonlySet<string>,
): ISchema {
    const fields: ISchema = {
        index: syntheticField(`${hidPrefix}.index`, 'index', 'number', 'Iteration index'),
    };
    if (nodeTypeBehavior(container.data.descriptor.id).loopItemSource) {
        const element = loopItemElement(container, nodes, edges, helpers, visiting);
        fields.item = element
            ? { ...element, _hid: `${hidPrefix}.item`, name: 'item', label: 'Current item', optional: true } as IField
            : syntheticField(`${hidPrefix}.item`, 'item', 'unknown', 'Current item');
    }
    return fields;
}

/** Both loop scopes of a node — `loops` always complete (expression
 *  resolution needs it); whether it is OFFERED is the callers' rule. */
function enclosingLoopScope(
    nodeId: string,
    nodes: ScopeNode[],
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    helpers: IOutputResolverHelpers,
    visiting: ReadonlySet<string>,
): { loop?: ISchema; loops: ISchema; depth: number } {
    const containers = enclosingLoopContainers(nodeId, nodes);
    const loops: ISchema = {};
    for (const container of containers) {
        loops[container.id] = syntheticField(
            `${LOOPS_SCOPE_HID}.${container.id}`,
            container.id,
            'document',
            container.data.label ?? container.data.descriptor.label,
            { fields: loopLevelFields(container, nodes, edges, helpers, `${LOOPS_SCOPE_HID}.${container.id}`, visiting) },
        );
    }
    const innermost = containers[containers.length - 1];
    return {
        loop: innermost ? loopLevelFields(innermost, nodes, edges, helpers, LOOP_SCOPE_HID, visiting) : undefined,
        loops,
        depth: containers.length,
    };
}

/** The design-time loop scopes of a node (see {@link loopScopeSchemas}). */
export interface LoopScopeSchemas {
    /** `loop`: item/index of the INNERMOST enclosing loop. */
    loop?: ISchema;
    /** `loops`: every enclosing loop by container id, outermost first, each
     *  labelled with its container's label — offered while nested. */
    loops?: ISchema;
}

/**
 * The loop context keys a node reads at runtime (engine contract):
 * `{{context(loop:item)}}` / `loop:index` always mean the innermost loop;
 * every enclosing loop is addressable by its container id as
 * `{{context(loops:<containerId>/item)}}` / `…/index` (While levels: index
 * only). `loops` is only offered inside NESTED loops — in a single loop it
 * would repeat `loop`. Nothing on the top level.
 */
export function loopScopeSchemas(
    nodeId: string,
    nodes: ScopeNode[],
    edges: Array<Pick<Edge, 'source' | 'target'>>,
    helpers: IOutputResolverHelpers,
): LoopScopeSchemas {
    const scope = enclosingLoopScope(nodeId, nodes, edges, helpers, new Set());
    if (!scope.loop) return {};
    return scope.depth >= 2 ? { loop: scope.loop, loops: scope.loops } : { loop: scope.loop };
}

export interface PublishedOutputField {
    key: string;
    fieldType?: string;
}

/** Flat `a.b.c` key/type pairs of a nested output schema — the conditions
 *  builder's view, DERIVED from the same nested shape the picker shows.
 *  Documents, blocks and composites descend; `multiple` stays a single path (per-element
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
                && (['document', 'block', 'reference'].includes(field.fieldType) || isCompositeFieldType(field.fieldType));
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

/** Convenience `currentUser.*` subpaths — the group accepts ANY subpath (the
 *  builder's field side is freeSolo), these are just the common offers. */
const CURRENT_USER_PATHS = ['_hid', 'username', 'email', 'realName'] as const;

/**
 * The loop levels a node's conditions evaluate in, OUTERMOST first: its
 * enclosing loop containers — plus the node ITSELF when it is a loop
 * container with a conditions builder. A While re-checks its conditions
 * inside the iteration scope it is about to run (engine: WhileNode →
 * createChildContext), so there `loop` is the While's own `{ index }` and
 * `loops` ends with the While.
 */
function conditionLoopLevels(nodeId: string, nodes: ScopeNode[]): ScopeNode[] {
    const enclosing = enclosingLoopContainers(nodeId, nodes);
    const self = nodes.find((node) => node.id === nodeId);
    const ownScope = self !== undefined
        && self.data.descriptor.container === true
        && nodeTypeBehavior(self.data.descriptor.id).conditionsBuilder === true;
    return ownScope ? [...enclosing, self] : enclosing;
}

/**
 * Grouped context-path options for a node's conditions builder — everything
 * the engine's evaluation snapshot exposes for THIS node at runtime:
 * `trigger.*` from the trigger node's output schema, `nodes.<id>.*` for
 * UPSTREAM nodes only (loop-scope aware via upstreamNodesByDistance),
 * `vars.*` from upstream Variables nodes, the static `workflow.*` job meta,
 * `loop.*` for the innermost loop the conditions evaluate in (the enclosing
 * container, or a While's own pass), `loops.<containerId>.*` for every such
 * loop while nested, and `currentUser` with free subpaths. The options are
 * offers, not a whitelist — the builder's field side stays freeSolo
 * (arbitrary paths and `{{…}}` computed keys).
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

    // Resolved trigger outputs: a typed container (the Scan trigger's `data`)
    // is offered by its children, like a node's `values`/`content`.
    const trigger = nodes.find((node) => node.data.descriptor.trigger);
    for (const { key, fieldType } of flattenOutputSchema(triggerOutputFields(trigger, { entitySchemas: entitySchemas ?? {} }))) {
        options.push(option('trigger', `trigger.${key}`, fieldType));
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

    // Shared with the engine's job seeding (herp-types) — one meta-path list.
    for (const key of WORKFLOW_JOB_META_PATHS) {
        options.push(option('workflow', `workflow.${key}`, 'string'));
    }

    // Loop scope: one level per loop the conditions evaluate in (see
    // conditionLoopLevels); `item` only for a ForEach level. When its items
    // pill points at a typed list, the ELEMENT schema expands into typed
    // `….item.<field>` paths (same derivation the pill picker uses).
    const levelOptions = (group: string, base: string, container: ScopeNode): void => {
        if (nodeTypeBehavior(container.data.descriptor.id).loopItemSource) {
            const element = loopItemElement(container, nodes, edges, { entitySchemas: entitySchemas ?? {} });
            options.push(option(group, `${base}.item`, element?.fieldType));
            if (element) {
                for (const { key, fieldType } of flattenOutputSchema({ item: element })) {
                    if (key === 'item') continue; // the bare path is already offered
                    options.push(option(group, `${base}.${key}`, fieldType));
                }
            }
        }
        options.push(option(group, `${base}.index`, 'number'));
    };
    const levels = conditionLoopLevels(nodeId, nodes);
    const innermost = levels[levels.length - 1];
    // `loop` = the innermost level.
    if (innermost) levelOptions('loop', 'loop', innermost);
    // Nested loops: every level by container id (outermost first), the
    // same `loops` scope the pill picker offers.
    if (levels.length >= 2) {
        for (const container of levels) levelOptions('loops', `loops.${container.id}`, container);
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
