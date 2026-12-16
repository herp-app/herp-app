import type { ISchema } from "herp-types";

/**
 * @file Sorts the entries of a dynamic schema by their explicit order and renumbers them.
 */

/**
 * Ordering of dynamic schema entries (see `IDynamicSchemaEntry.order`).
 *
 * A dynamic schema is a MAP, and a map's key order is not a value: the
 * collaboration sync diffs values (a pure key reorder yields an empty JSON
 * Patch) and storage round-trips do not promise to keep it. The position is
 * therefore an explicit `order` number on the entry, and every reader of a
 * schema map — the manager's row list, the effective-schema composition, the
 * runtime schema endpoint — goes through `sortedSchemaEntries` instead of
 * `Object.entries`.
 */

/** The explicit position of an entry, or `undefined` when it carries none. */
export function entryOrder(entry: unknown): number | undefined {
    if (entry === null || typeof entry !== "object") return undefined;
    const order = (entry as { order?: unknown }).order;
    return typeof order === "number" && Number.isFinite(order) ? order : undefined;
}

/**
 * The entries of a schema map in their EFFECTIVE order: ascending by `order`,
 * stable for equal values, and entries without an `order` after the ordered
 * ones in their insertion order (legacy values keep the order they had).
 */
export function sortedSchemaEntries<T>(schema: Record<string, T> | undefined | null): Array<[string, T]> {
    if (!schema || typeof schema !== "object") return [];
    return Object.entries(schema)
        .map(([key, entry], index) => ({ key, entry, index, order: entryOrder(entry) }))
        .sort((a, b) => {
            if (a.order === undefined && b.order === undefined) return a.index - b.index;
            if (a.order === undefined) return 1;
            if (b.order === undefined) return -1;
            return a.order - b.order || a.index - b.index;
        })
        .map(({ key, entry }) => [key, entry]);
}

/** The schema map rebuilt with its keys in the effective order (a new object). */
export function sortSchema<T>(schema: Record<string, T> | undefined | null): Record<string, T> {
    const out: Record<string, T> = {};
    for (const [key, entry] of sortedSchemaEntries(schema)) out[key] = entry;
    return out;
}

/**
 * The position an APPENDED entry gets: one past the highest `order` in the
 * map, `0` for an empty or entirely unordered map. Callers restrict the map
 * to the entries the new one is appended after (e.g. the manager's own
 * entries).
 */
export function nextEntryOrder(schema: Record<string, unknown> | undefined | null): number {
    let max = -1;
    for (const entry of Object.values(schema ?? {})) {
        const order = entryOrder(entry);
        if (order !== undefined && order > max) max = order;
    }
    return max + 1;
}

/**
 * The given entries with `order` rewritten to their position 0..n-1 — what a
 * reorder stores, and what the composition stamps on its result so that any
 * later sort by `order` reproduces the composed key order.
 */
export function withPositionalOrder(entries: Array<[string, ISchema[string]]>): ISchema {
    const out: ISchema = {};
    entries.forEach(([key, entry], index) => {
        out[key] = { ...entry, order: index } as ISchema[string];
    });
    return out;
}
