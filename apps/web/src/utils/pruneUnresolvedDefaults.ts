import type { IField, IFieldMultiple, ISchema, IValues } from "herp-types";
import { hasExpressions } from "herp-expressions";
import { isOfType } from "./helper";

/**
 * @file Strips the create-mode defaults a form must not start from once their expressions were
 * resolved: a template that stayed a template, an absent value, and an empty text ('') — never a
 * default, the rule the shared generateFieldState and defaultValuesFromSchema seed by.
 */

/** A template that stayed a template (no context published, no fallback). */
function isUnresolvedTemplate(value: unknown): boolean {
    return typeof value === "string" && hasExpressions(value);
}

/** `mode: 'store'` means the template IS the value (e.g. a message template
 *  entity) — such a default must survive. Any other mode, or no expressions
 *  config at all, leaves defaults resolution-eligible: a leftover `{{…}}` is a
 *  failed resolution, never a value. */
function keepsRawTemplates(field: IField | undefined): boolean {
    return field?.expressions?.mode === "store";
}

/** Sub-field schema of a document/block field (the shape its default holds). */
function subSchema(field: IField | undefined): ISchema | undefined {
    if (field && (field.fieldType === "document" || field.fieldType === "block")) {
        return field.fields as ISchema | undefined;
    }
    return undefined;
}

/** The per-entry field of a multiple (its default is an array of item values). */
function itemField(field: IField | undefined): IField | undefined {
    return field && isOfType<IFieldMultiple>(field, "items") ? field.items : undefined;
}

/**
 * Prunes one default value. Returns `undefined` when the value must be dropped.
 *
 * `storeScope` accumulates down the tree: a list default lives on the MULTIPLE
 * field (its `defaultValue`), so a store-mode multiple shields every entry;
 * likewise a store-mode document shields its assembled sub-defaults. A nested
 * field can also declare `mode: 'store'` on its own.
 */
function pruneValue(value: unknown, field: IField | undefined, storeScope: boolean): unknown {
    const inStoreScope = storeScope || keepsRawTemplates(field);

    // An absent default is no default — mode-independent (a resolver that found
    // nothing yields undefined/null, which must never become a phantom value).
    // Nor is an empty text: '' is never a default, also when an expression
    // resolved to it.
    if (value === undefined || value === null || value === "") return undefined;

    if (isUnresolvedTemplate(value)) {
        return inStoreScope ? value : undefined;
    }

    if (Array.isArray(value)) {
        const entryField = itemField(field);
        const kept = value
            .map(entry => pruneValue(entry, entryField, inStoreScope))
            .filter(entry => entry !== undefined);
        return kept.length > 0 ? kept : undefined;
    }

    if (typeof value === "object") {
        const entries = Object.entries(value).filter(([key]) => key !== "_hid");
        // Not a sub-document default shape (e.g. a bare hid object) — pass it
        // through untouched instead of misreading it as "all defaults pruned".
        if (entries.length === 0) return value;

        const fields = subSchema(field);
        const output: Record<string, unknown> = {};
        let keptKeys = 0;
        for (const [key, entry] of entries) {
            const pruned = pruneValue(entry, fields?.[key], inStoreScope);
            if (pruned === undefined) continue;
            output[key] = pruned;
            keptKeys++;
        }
        // A sub-document whose every default was pruned is no default (mirrors
        // defaultValuesFromSchema, which only emits non-empty sub-documents).
        if (keptKeys === 0) return undefined;
        const hid = (value as IValues)._hid;
        if (hid !== undefined) output._hid = hid;
        return output;
    }

    return value;
}

/**
 * Strips schema defaults that could not be resolved, so an unresolvable
 * expression default behaves as NO default instead of leaking a phantom value
 * into the form:
 *   `["{{context(currentTenant:/currentTenant)}}"]` with nothing published
 *   would otherwise become `[undefined]` — one empty, meaningless row.
 *
 * Walks the FULL default tree (nested documents/blocks and arrays included).
 * The one exception is `expressions.mode === 'store'` — there the template IS
 * the value (e.g. a message template entity), so such a default survives.
 * Every other field (mode 'resolve' or no expressions config) is
 * resolution-eligible, so its leftover `{{…}}` template is pruned. Absent
 * values (undefined/null) and empty texts ('') are always dropped, whatever
 * the mode.
 *
 * Mirrors the backend rule in `Schema.build` ("an unresolvable expression
 * default is no default, unless the field stores raw templates"), keeping both
 * sides of the boundary consistent. Only DEFAULTS pass through here — loaded
 * record values are never pruned.
 */
export default function pruneUnresolvedDefaults(values: IValues, schema: ISchema): IValues {
    const output: IValues = { _hid: values._hid ?? "" };

    for (const [key, value] of Object.entries(values)) {
        if (key === "_hid") continue;
        const pruned = pruneValue(value, schema[key], false);
        if (pruned === undefined) continue;
        output[key] = pruned;
    }

    return output;
}
