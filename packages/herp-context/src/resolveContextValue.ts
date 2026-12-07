/**
 * @file The ONE context path walker of FE and BE: `{{context(key:path)}}` walks
 * `data[key].values` by `path`. When the walk meets a hid string and the path goes
 * on, it continues in the record the reference cache holds for that hid
 * (`data[REFERENCE_CACHE_KEY].values[hid]`), so `formValues:/entity/fields` reads
 * the fields of the picked entity. A hid the cache does not hold gives undefined,
 * as such a path always did, and `resolveContextValueDetailed` names it so a
 * loader can fetch it. It also names the hids it read from the cache, so the
 * loader can keep those records fresh.
 */

/** A single published context entry: its values and (optional) schema. Mirrors
 *  the FE DataContext instance `data[key]` and the BE ContextDocument `data[key]`. */
export interface ContextEntry {
    values?: Record<string, unknown>;
    schema?: unknown;
}

/** A context data map: context key → entry. */
export type ContextData = Record<string, ContextEntry>;

/** The context key of the reference cache: its values map a hid to the record of
 *  that hid. The web fills it with records it loads (see referenceCache.ts there). */
export const REFERENCE_CACHE_KEY = 'references';

/** The shape of a hid, `<Type>.<24 lowercase hex>`. The same rule as HID_PATTERN
 *  in herp-types, which this package does not depend on. */
const HID_SHAPE = /^[A-Za-z][A-Za-z0-9_]*\.[0-9a-f]{24}$/;

/** What `resolveContextValueDetailed` found. */
export interface ContextValueDetail {
    value: unknown;
    /** The hid the walk had to follow but the reference cache does not hold. */
    missingReference?: string;
    /** The hids whose cached record the walk read, in walk order. Absent when there are none. */
    followedReferences?: string[];
}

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
 * Like `resolveContextValue`, and also names the hid the walk could not follow
 * because the reference cache has no record for it, and the hids it read there.
 */
export function resolveContextValueDetailed(
    data: ContextData | undefined,
    contextKey: string,
    path: string,
): ContextValueDetail {
    const entry = data?.[contextKey];
    if (!entry || !entry.values) return { value: undefined };

    const normalized = normalizeContextPath(path);
    if (!normalized) return { value: entry.values };

    const cache = data?.[REFERENCE_CACHE_KEY]?.values;
    const followed: string[] = [];
    // The result, with the read hids only when there are some.
    const detail = (value: unknown, missingReference?: string): ContextValueDetail => ({
        value,
        ...(missingReference ? { missingReference } : {}),
        ...(followed.length > 0 ? { followedReferences: followed } : {}),
    });
    let acc: unknown = entry.values;
    for (const segment of normalized.split('.')) {
        // A hid with more path after it: go on in the record of that hid.
        if (typeof acc === 'string' && HID_SHAPE.test(acc)) {
            const record = cache?.[acc];
            if (record === undefined) return detail(undefined, acc);
            followed.push(acc);
            acc = record;
        }
        if (acc == null || typeof acc !== 'object') return detail(undefined);
        acc = (acc as Record<string, unknown>)[segment];
    }
    return detail(acc);
}

/**
 * Resolve `{{context(contextKey:path)}}` against a context data map:
 * `data[contextKey].values` walked by `path`. Path accepts slash or dot
 * notation; a leading `/` or `./` is stripped (the path is relative to the
 * context's values root). An empty path returns the whole `values` object;
 * a missing key or path segment returns `undefined`. A hid string in the middle
 * of the path continues in the reference cache (see REFERENCE_CACHE_KEY).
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
    return resolveContextValueDetailed(data, contextKey, path).value;
}
