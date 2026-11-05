import { CONTENT_TYPE_ROOT, typeFamilyOf, typeOfHidOrType } from "herp-types";
import type { TransformContext } from "./index.js";

/**
 * @file The toTable lookup that `resolve` and `resolveMultiple` share. It loads a herp content hid
 * first when the value is one, then runs the lookup query against the source database.
 */

/** The toTable lookup config shared by `resolve` and `resolveMultiple`. */
export interface IToTableLookupConfig {
    /** Lookup executed against the source db; `%value%` is bound to the value. */
    lookupQuery: string;
    /** Column of the lookup result that carries the resolved value. */
    columnName: string;
    /** herp field read when the value is a `Content__` hid that must be dereferenced first. */
    herpField: string;
    valueFnc?: string;
}

export type ToTableLookupResult =
    | { resolved: true; value: unknown }
    /**
     * `valueSearched` is what the lookup actually ran with (post-dereference,
     * post-valueFnc) — callers report it on fallback. Absent when the miss
     * happened before a lookup could run (empty value / dereference error).
     */
    | { resolved: false; reason: "empty" | "derefError" | "noMatch"; valueSearched?: unknown };

/**
 * One toTable lookup: dereference a herp `Content__` hid to the configured
 * `herpField`, apply the optional `valueFnc`, run the `lookupQuery` and pick
 * `columnName` from the first row. Shared by `resolve` (single value) and
 * `resolveMultiple` (per array element).
 *
 * `derefCache` deduplicates `herp.get` calls for repeated hids within one
 * transformer invocation (resolveMultiple resolves its elements in parallel,
 * so the cache stores the promise, not the settled document).
 */
export async function lookupToTable(
    cfg: IToTableLookupConfig,
    ctx: TransformContext,
    value: unknown,
    derefCache?: Map<string, ReturnType<TransformContext["herp"]["get"]>>,
): Promise<ToTableLookupResult> {
    let valueToSearch: unknown = value;

    // dereference herp _hid → field value first
    if (typeof value === "string" && typeFamilyOf(typeOfHidOrType(value)) === CONTENT_TYPE_ROOT) {
        try {
            let pending = derefCache?.get(value);
            if (!pending) {
                pending = ctx.herp.get(value);
                derefCache?.set(value, pending);
            }
            const doc = await pending;
            if (doc) valueToSearch = doc.values[cfg.herpField];
        } catch (e) {
            console.warn(`lookupToTable: dereference ${value}`, (e as Error).message);
            return { resolved: false, reason: "derefError" };
        }
    }

    if (valueToSearch === undefined || valueToSearch === null || valueToSearch === "") {
        return { resolved: false, reason: "empty" };
    }

    if (cfg.valueFnc) {
        valueToSearch = await ctx.valueFns.apply(cfg.valueFnc, valueToSearch);
    }

    try {
        const rows = await ctx.adapter.lookup(cfg.lookupQuery, { value: valueToSearch });
        if (rows.length >= 1 && rows[0][cfg.columnName] != null) {
            return { resolved: true, value: rows[0][cfg.columnName] };
        }
    } catch (e) {
        console.warn(`lookupToTable: lookup error`, (e as Error).message);
    }
    return { resolved: false, reason: "noMatch", valueSearched: valueToSearch };
}
