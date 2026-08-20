import type { IValues } from "herp-types";
import { hasExpressions } from "herp-expressions";

/** A value that never made it through expression resolution. */
function isUnresolved(value: unknown): boolean {
    if (value === undefined || value === null) return true;
    // A template that stayed a template (no context published, no fallback).
    return typeof value === "string" && hasExpressions(value);
}

/**
 * Strips schema defaults that could not be resolved, so an unresolvable
 * expression default behaves as NO default instead of leaking a phantom value
 * into the form:
 *   `["{{context(currentTenant:/currentTenant)}}"]` with nothing published
 *   would otherwise become `[undefined]` — one empty, meaningless row.
 *
 * Mirrors the backend rule in `Schema.build` ("an unresolvable expression
 * default is no default"), keeping both sides of the boundary consistent.
 * Only DEFAULTS pass through here — loaded record values are never pruned.
 */
export default function pruneUnresolvedDefaults(values: IValues): IValues {
    const output: IValues = { _hid: values._hid ?? "" };

    for (const [key, value] of Object.entries(values)) {
        if (key === "_hid") continue;

        if (Array.isArray(value)) {
            const kept = value.filter(entry => !isUnresolved(entry));
            if (kept.length > 0) output[key] = kept;
            continue;
        }

        if (isUnresolved(value)) continue;
        output[key] = value;
    }

    return output;
}
