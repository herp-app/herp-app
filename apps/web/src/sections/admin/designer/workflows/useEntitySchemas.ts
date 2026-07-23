import type { IField, ISchema } from 'herp-types';
import type { Node } from 'reactflow';
import type { WorkflowNodeData } from './workflowTypes';
import { useMemo, useRef } from 'react';
import { isEqual } from 'lodash';
import { useQueries } from '@tanstack/react-query';
import {
    FETCH_LIST_NODE_TYPE_ID,
    FETCH_NODE_TYPE_ID,
    entityBindingOf,
} from './workflowMapping';

/** Entity field schemas by "bundle/entity" — feeds the design-time schema
 *  expansions (pill picker, condition path options). */
export type EntitySchemaMap = Record<string, ISchema>;

export function entitySchemaKey(binding: { bundle: string; entity: string }): string {
    return `${binding.bundle}/${binding.entity}`;
}

/**
 * Entity schemas of the fetch nodes' bundle/entity bindings — fetched once
 * per distinct binding (react-query cached, `/entities/<bundle>/<name>`).
 * Deep-equal stabilized: useQueries returns a fresh array every render;
 * without the ref the derived schema objects would change identity each
 * render and every consumer memo (and the context publish effect) would
 * churn.
 */
export default function useEntitySchemas(nodes: Node<WorkflowNodeData>[]): EntitySchemaMap {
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
    return ref.current;
}
