import type { FieldPath, IFilter, IFilterFields, IValues } from 'herp-types';
import { escapeRegexLiteral } from 'herp-types';
import { get, isPlainObject } from 'lodash';
import { Query } from 'mingo';
import { getHid, getLabelKey } from '../../../../utils/helper';
import { templateContentPaths } from '../../../../utils/referenceTemplate';
import { effectiveLabelTemplate } from '../../../../utils/useReferenceLabel';

/**
 * @file Pure helpers of the default reference input widget (FieldReferenceDefault)
 * — extracted for spec coverage; the widget itself is glue around herp-ui's
 * Autocomplete. The server search looks at the direct fields the label template names (the
 * widget's label override, else the entity's default reference label), else at fields derived
 * from the loaded records.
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
 * The direct (not nested) fields of the referenced record a label template names, each once. A
 * nested path (`product.title`) cannot be matched by a `$regex` on the stored record, so it is
 * left out.
 */
export function templateSearchFields(template?: string): string[] {
    return templateContentPaths(template).filter((path) => !path.includes("."));
}

/**
 * The fields the server search of a reference picker looks at, comma-separated for
 * buildReferenceSearchFilter: the direct fields of the effective label template (the widget's
 * label override, else the entity's default reference label), else `autoFields`, the fields
 * derived from the loaded records (autoSearchLabelFields). Undefined when there are none.
 */
export function referenceSearchFields(args: { widgetTemplate?: string; entityTemplate?: string; autoFields?: string }): string | undefined {
    const fields = templateSearchFields(effectiveLabelTemplate(args.widgetTemplate, args.entityTemplate));
    return fields.length > 0 ? fields.join(",") : args.autoFields;
}

/**
 * Derive the server-side searchable label field(s) when no label template
 * names any — the common case for plain reference fields (e.g. a `multiple`
 * of references) whose entity has no default reference label. Uses the same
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
        const key = getLabelKey(item);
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

/** Direct (non-nested) fields eligible for the server-side search —
 *  nested/populated paths cannot be matched by a `$regex` on the
 *  stored record and stay on client-side filtering of the capped list. */
export function searchableLabelFields(searchFields?: string): string[] {
    return (searchFields ?? "")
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
    /** The fields to search, comma-separated (see referenceSearchFields). */
    searchFields?: string;
}): IFilter | undefined {
    const { base, term, searchFields } = args;
    if (!term) {
        return base;
    }

    const fields = searchableLabelFields(searchFields);
    if (fields.length === 0) {
        return base;
    }

    const escaped = escapeRegexTerm(term);
    const orBranches: IFilterFields[] = fields.map(field => ({ [field]: { $regex: escaped, $options: "i" } }));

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

// ── Reference filter: drop conditions whose pill could not resolve ─────────

const isEmptyLeaf = (value: unknown): boolean => value === undefined || value === null || value === "";

/**
 * Removes the filter conditions whose context pill fell back (their leaf
 * resolved to an EMPTY `defaultValue:`), then prunes the now-empty parents.
 * A `{"product": {"$eq": "{{context(formValues:/product;defaultValue:)}}"}}`
 * without a product picked yet thus becomes "no condition" — the picker lists
 * everything instead of matching `product == ""` (nothing). Pills with an
 * `error:` fallback never get here: they throw and the list stays blocked.
 * Returns undefined when no condition is left at all.
 */
export function withoutFallbackConditions<T extends Record<string, unknown>>(filter: T | undefined, fallbackPaths: FieldPath[] | undefined): T | undefined {
    if (!filter) return undefined;
    if (!fallbackPaths || fallbackPaths.length === 0) return filter;
    const copy = JSON.parse(JSON.stringify(filter)) as T;
    for (const path of fallbackPaths) {
        if (path.length === 0 || !isEmptyLeaf(get(copy, path))) continue;
        deleteAndPrune(copy, path);
    }
    const fields = (copy as { fields?: unknown }).fields;
    const hasFields = isPlainObject(fields) && Object.keys(fields as object).length > 0;
    const hasOther = Object.keys(copy).some((key) => key !== "fields" && key !== "_hid");
    return hasFields || hasOther ? copy : undefined;
}

/** Deletes the leaf at `path` and every parent that became empty by it. */
function deleteAndPrune(root: Record<string, unknown>, path: FieldPath): void {
    for (let depth = path.length; depth > 0; depth--) {
        const parentPath = path.slice(0, depth - 1);
        const key = path[depth - 1];
        const parent: unknown = parentPath.length === 0 ? root : get(root, parentPath);
        if (Array.isArray(parent)) {
            parent.splice(Number(key), 1);
            if (parent.length > 0) return;
        } else if (isPlainObject(parent)) {
            delete (parent as Record<string, unknown>)[String(key)];
            if (Object.keys(parent as object).length > 0) return;
        } else {
            return;
        }
        if (parentPath.length === 0) return;
    }
}

// ── Fill sibling fields from the selected item ─────────────────────────────

export interface IFillFieldMapping {
    /** Target field path relative to the reference field's parent (dot notation split). */
    target: string[];
    /** Key (dot path) on the selected item to read; defaults to the target key. */
    source: string;
}

/**
 * Parses the widget's `fillFields` configuration: one `target=source` pair per
 * line or comma, `source` optional (same key as the target). Whitespace and
 * empty entries are ignored, so `product` alone means `product=product`.
 */
export function parseFillFields(configuration: string | undefined): IFillFieldMapping[] {
    if (!configuration) return [];
    return configuration
        .split(/[\n,]/)
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
        .map((entry) => {
            const [targetRaw, sourceRaw] = entry.split("=");
            const target = targetRaw.trim();
            const source = (sourceRaw ?? target).trim();
            return { target: target.split("."), source: source.length > 0 ? source : target };
        })
        .filter((mapping) => mapping.target.length > 0 && mapping.target[0].length > 0);
}

/**
 * The form writes a fill produces for one selected item: for every mapping the
 * item's source value goes to the sibling target path. Values the item does
 * not carry are skipped — the target keeps what it has (a variant without a
 * product leaves the product field alone). Reference values arrive as hids;
 * a populated object is reduced to its hid so the target stays a reference.
 */
export function fillValuesFromItem(item: IValues, mappings: IFillFieldMapping[], fieldPath: FieldPath): Array<{ fieldPath: FieldPath; value: unknown }> {
    const parentPath = fieldPath.slice(0, -1);
    const writes: Array<{ fieldPath: FieldPath; value: unknown }> = [];
    for (const mapping of mappings) {
        const raw: unknown = get(item, mapping.source);
        if (isEmptyLeaf(raw)) continue;
        const value = isPlainObject(raw) && "_hid" in (raw as object) ? getHid(raw as IValues) : raw;
        writes.push({ fieldPath: [...parentPath, ...mapping.target], value });
    }
    return writes;
}

/** The hid of a loaded reference, or the value itself when it is no loaded reference. */
function asHidWhenLoaded(value: unknown): unknown {
    if (!isPlainObject(value)) return value;
    return getHid(value) || value;
}

/**
 * `content` with every loaded reference on its top level as its hid, also inside a list. A record
 * loaded by its hid comes with its references as objects, the api stores and filters them as hids.
 */
export function withReferencesAsHids(content: IValues): IValues {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(content)) {
        out[key] = Array.isArray(value) ? value.map(asHidWhenLoaded) : asHidWhenLoaded(value);
    }
    return out as IValues;
}

/**
 * True when the selected record fits the reference filter. It checks the record as it was loaded
 * and as the api stores it, with hids for its references. So a filter like `entity $eq <hid>`
 * keeps a record whose entity came loaded as an object.
 */
export function matchesReferenceFilter(filterFields: IFilterFields | undefined, content: IValues): boolean {
    const query = new Query(filterFields ?? {});
    return query.test(content) || query.test(withReferencesAsHids(content));
}
