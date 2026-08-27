/** A single published context entry: its values and (optional) schema. Mirrors
 *  the FE DataContext instance `data[key]` and the BE ContextDocument `data[key]`. */
export interface ContextEntry {
    values?: Record<string, unknown>;
    schema?: unknown;
}

/** A context data map: context key → entry. */
export type ContextData = Record<string, ContextEntry>;

/**
 * Normalize a context expression path to plain dot notation. Paths accept
 * slash or dot notation; a leading `/` or `./` is stripped (the path is
 * relative to the context's values root) and stray leading/trailing dots are
 * trimmed. Returns `''` for a path addressing the root itself.
 *
 * Exported on its own so every consumer that walks context paths over other
 * value roots (e.g. the record being written) shares the ONE normalization
 * `resolveContextValue` uses.
 */
export function normalizeContextPath(path: string): string {
    return path
        .replace(/^\.?\//, '')   // drop a leading "/" or "./"
        .replace(/\//g, '.')     // slash → dot notation
        .replace(/^\.+|\.+$/g, ''); // trim stray leading/trailing dots
}

/**
 * Resolve `{{context(contextKey:path)}}` against a context data map:
 * `data[contextKey].values` walked by `path`. Path accepts slash or dot
 * notation; a leading `/` or `./` is stripped (the path is relative to the
 * context's values root). An empty path returns the whole `values` object;
 * a missing key or path segment returns `undefined`.
 *
 * ONE implementation for every consumer — the FE designer/runtime and the BE
 * resolver — so the same expression resolves identically everywhere (the FE/BE
 * isomorphism the contract model promises).
 */
export function resolveContextValue(
    data: ContextData | undefined,
    contextKey: string,
    path: string,
): unknown {
    const entry = data?.[contextKey];
    if (!entry || !entry.values) return undefined;

    const normalized = normalizeContextPath(path);
    if (!normalized) return entry.values;

    let acc: unknown = entry.values;
    for (const segment of normalized.split('.')) {
        if (acc == null || typeof acc !== 'object') return undefined;
        acc = (acc as Record<string, unknown>)[segment];
    }
    return acc;
}
