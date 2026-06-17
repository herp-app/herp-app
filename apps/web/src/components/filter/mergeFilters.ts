import type { IFilter, IFilterFields } from "herp-types";

function isEmptyValue(v: unknown): boolean {
    return v === undefined || v === null || v === "";
}

/**
 * Recursively strip empty values from a filter's `.fields`:
 *  - scalar operator values that are "" / null / undefined are dropped;
 *  - array operator values (e.g. `$in`) have their empty elements removed,
 *    and the operator is dropped when the array ends up empty;
 *  - an operator object / field / `$and` / `$or` group that becomes empty is
 *    dropped, and the whole filter collapses to `undefined` when nothing
 *    remains.
 * Used so an unresolved context expression (e.g. a `contentId` that isn't
 * available yet, or a designer preview without a picked record) never gets
 * sent as `{$in: [""]}` — which the backend rejects as an invalid reference.
 */
function cleanFilterFields(fields: IFilterFields): IFilterFields | undefined {
    const out: Record<string, unknown> = {};
    for (const [key, cond] of Object.entries(fields)) {
        if (cond === undefined || cond === null) continue;

        if (key === "$and" || key === "$or") {
            if (!Array.isArray(cond)) continue;
            const children = cond
                .map((c) => cleanFilterFields(c as IFilterFields))
                .filter((c): c is IFilterFields => !!c && Object.keys(c).length > 0);
            if (children.length > 0) out[key] = children;
            continue;
        }

        if (typeof cond === "object" && !Array.isArray(cond)) {
            const ops: Record<string, unknown> = {};
            for (const [op, val] of Object.entries(cond as Record<string, unknown>)) {
                if (Array.isArray(val)) {
                    const cleaned = val.filter((x) => !isEmptyValue(x));
                    if (cleaned.length > 0) ops[op] = cleaned;
                } else if (!isEmptyValue(val)) {
                    ops[op] = val;
                }
            }
            if (Object.keys(ops).length > 0) out[key] = ops;
            continue;
        }

        if (Array.isArray(cond)) {
            const cleaned = cond.filter((x) => !isEmptyValue(x));
            if (cleaned.length > 0) out[key] = cleaned;
        } else if (!isEmptyValue(cond)) {
            out[key] = cond;
        }
    }
    return Object.keys(out).length > 0 ? (out as IFilterFields) : undefined;
}

/** Drop empty/unresolved values from a filter; returns undefined when nothing
 *  meaningful remains. See cleanFilterFields. */
export function dropEmptyFilterValues(filter: IFilter | undefined): IFilter | undefined {
    if (!filter?.fields) return undefined;
    const fields = cleanFilterFields(filter.fields);
    if (!fields || Object.keys(fields).length === 0) return undefined;
    return { _hid: filter._hid ?? "", fields };
}

/**
 * AND-merge several filters into one. `.fields` are combined key-by-key:
 *  - field-path keys → operator objects are spread together (AND within a
 *    field; implicit AND across different fields, like Mongo).
 *  - `$and` / `$or` keys → their arrays are concatenated.
 * Mirrors how the backend spread-merges permission/tenant filters in
 * `ContentResolver.findContent`. Returns undefined when nothing is left.
 */
export function mergeFilters(...filters: Array<IFilter | undefined>): IFilter | undefined {
    const present = filters.filter(
        (f): f is IFilter => !!f && !!f.fields && Object.keys(f.fields).length > 0,
    );
    if (present.length === 0) return undefined;
    if (present.length === 1) return present[0];

    const fields: IFilterFields = {};
    for (const f of present) {
        for (const [key, cond] of Object.entries(f.fields)) {
            if (cond === undefined || cond === null) continue;
            if (key === "$and" || key === "$or") {
                const existing = Array.isArray(fields[key]) ? (fields[key] as Array<IFilterFields>) : [];
                const incoming = Array.isArray(cond) ? (cond as Array<IFilterFields>) : [];
                (fields as Record<string, unknown>)[key] = [...existing, ...incoming];
            } else if (typeof cond === "object" && !Array.isArray(cond)) {
                const existing = (fields[key] && typeof fields[key] === "object" && !Array.isArray(fields[key]))
                    ? (fields[key] as Record<string, unknown>)
                    : {};
                (fields as Record<string, unknown>)[key] = { ...existing, ...(cond as Record<string, unknown>) };
            } else {
                (fields as Record<string, unknown>)[key] = cond;
            }
        }
    }
    return { _hid: "", fields } as IFilter;
}
