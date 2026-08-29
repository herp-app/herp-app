import type { IFilter, IFilterFields, IValues } from 'herp-types';
import { escapeRegexLiteral } from 'herp-types';
import { getHid, getLabelKey } from '../../../../utils/helper';

/**
 * Pure helpers of the default reference input widget (FieldReferenceDefault)
 * — extracted for spec coverage; the widget itself is glue around MUI's
 * Autocomplete.
 */

export interface ReferenceOption {
    name: string;
    value: string;
    key?: string;
    visible?: boolean;
}

/**
 * The value a reference option PERSISTS for `item`: with a configured
 * `valueKey` (see IFieldReferenceOptions.valueKey) the referenced BC's
 * `values[valueKey]` — e.g. the workflow bundle/entity NAME bindings store
 * `"his"` / `"orders"` — falling back to the item's hid when the key is
 * missing/empty. Without a valueKey: plain hid storage (the default).
 */
export function referenceOptionValue(item: IValues, valueKey?: string): string {
    if (valueKey) {
        const raw = item[valueKey];
        if (raw !== undefined && raw !== null && raw !== "") {
            return String(raw);
        }
    }
    return getHid(item);
}

/** Escape regex metacharacters so the raw input matches literally —
 *  delegates to the SHARED herp-types helper the filter builders use too. */
export function escapeRegexTerm(term: string): string {
    return escapeRegexLiteral(term);
}

/**
 * Derive the server-side searchable label field(s) when the widget has NO
 * `labelField` configured — the common case for plain reference fields (e.g.
 * a `multiple` of references) that never declare a fieldWidget. Uses the same
 * auto-detection `getLabel` renders with (title → label → name → email →
 * number → first display-worthy string), taken from the loaded items, so the
 * search matches exactly what the user reads in the option list. Distinct
 * keys across items join comma-separated (buildReferenceSearchFilter
 * $or-splits them). Returns undefined while nothing is loaded / derivable.
 */
export function autoSearchLabelFields(items?: IValues[]): string | undefined {
    if (!items || items.length === 0) {
        return undefined;
    }
    const keys: string[] = [];
    for (const item of items) {
        const key = getLabelKey(item, undefined, true);
        if (key && !key.includes(".") && !keys.includes(key)) {
            keys.push(key);
        }
    }
    return keys.length > 0 ? keys.join(",") : undefined;
}

/**
 * Per-type variant of {@link autoSearchLabelFields} for the referenceMultiple
 * widgets: those target MULTIPLE entity types (field config
 * `references: [{type, path}]`, fetched one request per type), and each type
 * derives its own search field(s) from ITS loaded items, latched in a
 * type-keyed map. A type whose page yields nothing derivable keeps its
 * previous derivation (never un-derives), so a zero-hit search cannot
 * oscillate a type between searched and unsearched fetches. Returns `current`
 * (same reference) when nothing changed, so components can latch via
 * `setState(prev => deriveTypeSearchLabelFields(prev, results))` without
 * re-render loops.
 */
export function deriveTypeSearchLabelFields(
    current: Record<string, string>,
    results: ReadonlyArray<{ type: string; data?: IValues[] }>,
): Record<string, string> {
    let next: Record<string, string> | undefined;
    for (const result of results) {
        const derived = autoSearchLabelFields(result.data);
        if (derived && derived !== (next ?? current)[result.type]) {
            next = next ?? { ...current };
            next[result.type] = derived;
        }
    }
    return next ?? current;
}

/** Direct (non-nested) label fields eligible for the server-side search —
 *  nested/populated label paths cannot be matched by a `$regex` on the
 *  stored record and stay on client-side filtering of the capped list. */
export function searchableLabelFields(labelField?: string): string[] {
    return (labelField ?? "")
        .split(",")
        .map(part => part.trim())
        .filter(part => part.length > 0 && !part.includes("."));
}

/**
 * Merge the resolved reference filter with a server-side label search so
 * typing reaches items beyond the fetch cap. Case-insensitive "contains" in
 * the PORTABLE `{ $regex: "<escaped>", $options: "i" }` form — valid in
 * MongoDB AND in mingo, which backs the in-memory config-BC lists
 * (/bundles, /entities); an inline `(?i)` flag is PCRE-only and breaks JS
 * RegExp construction there.
 */
export function buildReferenceSearchFilter(args: {
    /** The resolved `reference.filter` (undefined when none/unresolvable). */
    base?: IFilter;
    /** Trimmed, debounced search term; empty returns `base` unchanged. */
    term: string;
    /** The widget's `labelField` configuration (comma-separated paths). */
    labelField?: string;
}): IFilter | undefined {
    const { base, term, labelField } = args;
    if (!term) {
        return base;
    }

    const labelFields = searchableLabelFields(labelField);
    if (labelFields.length === 0) {
        return base;
    }

    const escaped = escapeRegexTerm(term);
    const orBranches: IFilterFields[] = labelFields.map(field => ({ [field]: { $regex: escaped, $options: "i" } }));

    const baseFields = base?.fields ?? {};
    const mergedFields: IFilterFields = Object.keys(baseFields).length > 0
        ? { $and: [baseFields, { $or: orBranches }] }
        : { $or: orBranches };

    return { ...(base ?? { _hid: "" }), fields: mergedFields };
}

/**
 * valueKey mode: a stored value absent from the loaded options (legacy/unknown
 * name, a dependent filter narrowing the list, or the list still loading) must
 * stay displayable and must NEVER be wiped — the by-id fetch of hid mode
 * cannot resolve non-hid values, so the raw value itself becomes a synthetic
 * option. Hid mode (no valueKey) returns the options unchanged.
 */
export function withRawValueOption(options: ReferenceOption[], value: string | null | undefined, valueKey?: string): ReferenceOption[] {
    if (!valueKey || !value || options.some(option => option.value === value)) {
        return options;
    }
    return [...options, { name: value, value, key: value, visible: true }];
}
