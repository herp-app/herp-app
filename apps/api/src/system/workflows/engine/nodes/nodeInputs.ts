import type { JobContext } from "../JobContext.js";

/**
 * Shared input/config coercion for node implementations. Every helper takes
 * the human node label ("Fetch node", "Ask user input node") so the thrown
 * messages stay node-specific and actionable — resolved expression values are
 * author data, and a mis-typed expression must fail loudly instead of leaking
 * "[object Object]" into records or messages.
 */

/** Required string input: rejects absent values and non-primitives. */
export function requiredString(nodeLabel: string, inputs: Record<string, unknown>, key: string): string {
    const value = inputs[key];
    if (typeof value === "string" && value.length > 0) { return value; }
    if (typeof value === "number") { return String(value); }
    throw new Error(`${nodeLabel} requires a string \`${key}\` input`);
}

/** Optional string input: absent/empty yields undefined, non-primitives throw. */
export function optionalString(nodeLabel: string, inputs: Record<string, unknown>, key: string): string | undefined {
    const value = inputs[key];
    if (value === undefined || value === null || value === "") { return undefined; }
    if (typeof value === "string" || typeof value === "number") { return String(value); }
    throw new Error(`${nodeLabel} input \`${key}\` must be a string`);
}

/** Optional date input: absent/empty yields undefined, unparsable throws. */
export function optionalDate(nodeLabel: string, inputs: Record<string, unknown>, key: string): Date | undefined {
    const value = inputs[key];
    if (value === undefined || value === null || value === "") { return undefined; }
    if (value instanceof Date) { return value; }
    if (typeof value === "string" || typeof value === "number") {
        const date = new Date(value);
        if (!Number.isNaN(date.getTime())) { return date; }
    }
    throw new Error(`${nodeLabel} input \`${key}\` must be a date`);
}

/** The recipient hids of a `referenceMultiple` input value: an array of hid
 *  strings (tolerating populated `{_hid}` objects and a bare single hid). */
export function recipientHids(raw: unknown): string[] {
    const entries = Array.isArray(raw) ? raw : (raw !== undefined && raw !== null && raw !== "" ? [raw] : []);
    const hids: string[] = [];
    for (const entry of entries) {
        if (typeof entry === "string" && entry.length > 0) {
            hids.push(entry);
        } else if (entry && typeof entry === "object" && typeof (entry as { _hid?: unknown })._hid === "string") {
            hids.push(String((entry as { _hid: string })._hid));
        }
    }
    return hids;
}

/** The mandatory bundle/entity NAME binding of a content node's config. */
export function requiredEntityBinding(nodeLabel: string, config: Record<string, unknown>): { bundle: string; entity: string } {
    const { bundle, entity } = config as { bundle?: unknown; entity?: unknown };
    if (typeof bundle !== "string" || bundle.length === 0 || typeof entity !== "string" || entity.length === 0) {
        throw new Error(`${nodeLabel} requires bundle and entity in its configuration`);
    }
    return { bundle, entity };
}

/** The trigger's ambient tenant — forwarded to every content mutation so the
 *  resolver's cross-tenant guard applies exactly like on the REST path. */
export function ambientTenant(context: JobContext): string | undefined {
    const tenant = context.data.trigger.tenant;
    return typeof tenant === "string" ? tenant : undefined;
}
