/** A type chip of the command palette: one content type and its hit count. */
export interface TypeChip {
    /** Content type key `bundle__entity`. */
    type: string;
    count: number;
}

/**
 * The chips to show for a per-type search: every type with at least one hit,
 * most hits first (ties keep the reported order). Built from the per-type
 * totals the search reports — not from the hits on the page, which one large
 * type could fill on its own.
 */
export function deriveTypeChips(typeCounts: Record<string, number> | undefined): TypeChip[] {
    return Object.entries(typeCounts ?? {})
        .filter(([, count]) => count > 0)
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count);
}

/** Split a `bundle__entity` type key; undefined for anything else. */
export function splitTypeKey(type: string): { bundle: string; entity: string } | undefined {
    const [bundle, entity, ...rest] = type.split("__");
    return bundle && entity && rest.length === 0 ? { bundle, entity } : undefined;
}

/** The `bundle/entity` form the search endpoint's `types` parameter takes. */
export function toSearchType(type: string): string | undefined {
    const parts = splitTypeKey(type);
    return parts ? `${parts.bundle}/${parts.entity}` : undefined;
}

/** Fallback chip label when the entity's own label is not loaded: the entity name, capitalized. */
export function fallbackTypeLabel(type: string): string {
    const entity = splitTypeKey(type)?.entity ?? type;
    return entity.charAt(0).toUpperCase() + entity.slice(1);
}
