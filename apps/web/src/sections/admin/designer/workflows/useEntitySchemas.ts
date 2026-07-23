import type { IField, ISchema } from 'herp-types';
import type { Node } from 'reactflow';
import type { WorkflowNodeData } from './workflowTypes';
import { useMemo, useRef } from 'react';
import { isEqual } from 'lodash';
import { useQueries } from '@tanstack/react-query';
import {
    CREATE_DATA_NODE_TYPE_ID,
    FETCH_LIST_NODE_TYPE_ID,
    FETCH_NODE_TYPE_ID,
    UPDATE_DATA_NODE_TYPE_ID,
    contentReferenceBinding,
    entityBindingOf,
} from './workflowMapping';

/** Node types whose entity binding drives a schema expansion. */
const ENTITY_BOUND_NODE_TYPES = new Set([
    FETCH_NODE_TYPE_ID,
    FETCH_LIST_NODE_TYPE_ID,
    CREATE_DATA_NODE_TYPE_ID,
    UPDATE_DATA_NODE_TYPE_ID,
]);

/** Entity field schemas by "bundle/entity" — feeds the design-time schema
 *  expansions (pill picker, condition path options). */
export type EntitySchemaMap = Record<string, ISchema>;

export function entitySchemaKey(binding: { bundle: string; entity: string }): string {
    return `${binding.bundle}/${binding.entity}`;
}

/**
 * Entity schemas of the entity-bound nodes' (fetch/create/update)
 * bundle/entity bindings — fetched once
 * per distinct binding (react-query cached, `/entities/<bundle>/<name>`).
 * Deep-equal stabilized: useQueries returns a fresh array every render;
 * without the ref the derived schema objects would change identity each
 * render and every consumer memo (and the context publish effect) would
 * churn.
 */
export default function useEntitySchemas(nodes: Node<WorkflowNodeData>[]): EntitySchemaMap {
    // Reference targets discovered inside ALREADY LOADED schemas (previous
    // render's map) — grows the query list until the reachable entity graph
    // is loaded (converges; react-query dedupes the fetches). Needed so the
    // expansions can descend into referenced entities when a fetch node
    // populates.
    const loadedRef = useRef<EntitySchemaMap>({});
    const bindings = useMemo(() => {
        const seen = new Map<string, { bundle: string; entity: string }>();
        for (const node of nodes) {
            if (!ENTITY_BOUND_NODE_TYPES.has(node.data.descriptor.id)) continue;
            const binding = entityBindingOf(node);
            if (binding) seen.set(entitySchemaKey(binding), binding);
        }
        const addReferenceTargets = (schema: ISchema) => {
            for (const field of Object.values(schema)) {
                if (!field || typeof field !== 'object') continue;
                const target = contentReferenceBinding(field as IField);
                if (target) seen.set(entitySchemaKey(target), target);
                const sub = (field as IField & { fields?: ISchema }).fields;
                if (sub && typeof sub === 'object') addReferenceTargets(sub);
            }
        };
        for (const schema of Object.values(loadedRef.current)) addReferenceTargets(schema);
        return Array.from(seen.values());
    }, [nodes, loadedRef.current]); // eslint-disable-line react-hooks/exhaustive-deps

    const entityQueries = useQueries({
        queries: bindings.map((binding) => ({
            queryKey: [`/entities/${binding.bundle}/${binding.entity}`],
            staleTime: 1000 * 60 * 5,
        })),
    });

    const raw = useMemo<EntitySchemaMap>(() => {
        const map: EntitySchemaMap = {};
        bindings.forEach((binding, index) => {
            const entity = entityQueries[index]?.data as { fields?: Record<string, unknown> } | undefined;
            if (!entity?.fields) return;
            const fields: ISchema = {};
            for (const [name, definition] of Object.entries(entity.fields)) {
                // Unpopulated references stay hid strings — only embedded
                // field definitions are usable for the expansions.
                if (definition && typeof definition === 'object' && typeof (definition as IField).fieldType === 'string') {
                    fields[name] = definition as IField;
                }
            }
            if (Object.keys(fields).length > 0) map[entitySchemaKey(binding)] = fields;
        });
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [bindings, ...entityQueries.map((query) => query.data)]);

    const ref = useRef<EntitySchemaMap>(raw);
    if (!isEqual(ref.current, raw)) {
        ref.current = raw;
    }
    loadedRef.current = ref.current;
    return ref.current;
}
