import type { IEntity, IFieldReference, ISchema } from 'herp-types';

/** How many reference levels to expand into the pill schema (so chains like
 *  `referencedContent:/products/title` are offered). Bounded + cycle-guarded. */
export const REFERENCE_EXPAND_DEPTH = 2;

/** Fetches a target entity by bundle + entity name. Injected rather than
 *  hook-based so the recursion below stays off the React hook path. */
export type FetchEntity = (bundle: string, entity: string) => Promise<IEntity | undefined>;

/**
 * Expand a schema's reference (and backwards-reference) fields by inlining the
 * target entity's schema under the field's `fields` — `eachFieldDeep` (used by
 * the pill picker) then recurses into it and offers nested paths. Bounded by
 * `depth`, cycle-guarded by referenced content-type.
 */
export async function expandReferenceSchema(
    schema: ISchema,
    depth: number,
    visited: Set<string>,
    fetchEntity: FetchEntity,
): Promise<ISchema> {
    if (depth <= 0) return schema;
    const out: ISchema = {};
    for (const [name, field] of Object.entries(schema)) {
        const refType = (field as IFieldReference).reference?.type;
        const parts = refType ? refType.split('__') : [];
        if (refType && parts[0] === 'Content' && parts.length === 3 && !visited.has(refType)) {
            const childEntity = await fetchEntity(parts[1], parts[2]);
            const childSchema = childEntity?.fields as ISchema | undefined;
            if (childSchema && Object.keys(childSchema).length > 0) {
                const expandedChild = await expandReferenceSchema(
                    childSchema, depth - 1, new Set([...visited, refType]), fetchEntity);
                out[name] = { ...(field as object), fields: expandedChild } as unknown as ISchema[string];
                continue;
            }
        }
        out[name] = field;
    }
    return out;
}
