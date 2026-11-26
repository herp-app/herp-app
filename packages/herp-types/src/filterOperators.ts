/**
 * @file THE single source for filter operator sets, labels and value shapes —
 * shared, pure data/logic with no runtime dependencies.
 *
 * Consumed by:
 *   - api `system/filters/FilterUtils.getFiltersForField` via
 *     {@link filterOperatorKeysForField} (builds the real ISchema the
 *     /filter-schema endpoints serve; Field/ISchema construction stays there),
 *   - web `WorkflowConditionsEditor.buildConditionsFilterSchema` (builds the
 *     synthetic client-side filter schema for workflow conditions).
 *
 * Never duplicate these tables in api or web code — extend them here.
 */

/** The comparison operators filter schemas can offer. */
export type FilterOperatorKey =
    | "$eq" | "$ne" | "$in" | "$regex"
    | "$gt" | "$gte" | "$lt" | "$lte"
    | "$exists";

/**
 * Filter-schema generation mode:
 *   - "filter": schemas validating INCOMING request filters — permissive, every
 *     field accepts the full operator set (see {@link ALL_FILTER_OPERATOR_KEYS}).
 *   - "form": schemas rendered as filter FORMS — each field type offers only
 *     its per-type operator set (see {@link FILTER_OPERATOR_KEYS_PER_FIELD_TYPE}).
 */
export type FilterMode = "filter" | "form";

/**
 * Shape of an operator's value input relative to the filtered field:
 *   - "same-type":        one value typed like the field itself ($eq on a
 *     number field takes a number; the api types $regex by the source field
 *     the same way — on the web $regex only appears for string paths).
 *   - "multiple-of-type": an array whose items are typed like the field ($in).
 *   - "boolean":          a boolean toggle regardless of the field ($exists).
 */
export type FilterOperatorValueShape = "same-type" | "multiple-of-type" | "boolean";

export interface FilterOperatorDescriptor {
    key: FilterOperatorKey;
    /** Machine name of the generated value field (e.g. `notEqual` for $ne). */
    name: string;
    /** Human label — the identical wording on api-served and web-built schemas. */
    label: string;
    valueShape: FilterOperatorValueShape;
}

/** Descriptor per operator key — labels/names/value shapes both sides use. */
export const FILTER_OPERATORS: Record<FilterOperatorKey, FilterOperatorDescriptor> = {
    $eq: { key: "$eq", name: "equal", label: "equal", valueShape: "same-type" },
    $ne: { key: "$ne", name: "notEqual", label: "not equal", valueShape: "same-type" },
    $in: { key: "$in", name: "in", label: "one of", valueShape: "multiple-of-type" },
    $regex: { key: "$regex", name: "regex", label: "contains", valueShape: "same-type" },
    $gt: { key: "$gt", name: "gt", label: "greater than", valueShape: "same-type" },
    $gte: { key: "$gte", name: "gte", label: "greater than or equal", valueShape: "same-type" },
    $lt: { key: "$lt", name: "lt", label: "lower than", valueShape: "same-type" },
    $lte: { key: "$lte", name: "lte", label: "lower than or equal", valueShape: "same-type" },
    $exists: { key: "$exists", name: "exists", label: "exists", valueShape: "boolean" },
};

/**
 * Companion field to `$regex`: regex flags in the portable `{ $regex, $options }`
 * form (e.g. `"i"` for a case-insensitive contains). Not a standalone operator —
 * emitted (as a string field) only next to $regex in "filter" mode, so request
 * validation does not strip it; filter FORMS deliberately do not render it.
 */
export const FILTER_REGEX_OPTIONS_FIELD = { name: "options", label: "Regex options" } as const;

/** Wrapper field negating a nested operator map (`{ $not: { $eq: … } }`). */
export const FILTER_NOT_FIELD = { name: "not", label: "Not" } as const;

/**
 * VIRTUAL "starts with" operator for string-typed condition builders. UI-only:
 * the builder offers it next to `$regex`/contains, but it is STORED as the
 * portable anchored `{ $regex: "^<escaped literal>" }` (see
 * {@link buildStartsWithRegex}) — it never travels on the wire, so it is
 * deliberately NOT part of {@link FilterOperatorKey} and never appears in
 * "filter"-mode validation schemas. Like the builder's contains it carries no
 * `$options`, so case behavior follows each backend exactly as `$regex` does.
 */
export const FILTER_STARTS_WITH_OPERATOR = {
    key: "$startsWith",
    name: "startsWith",
    label: "starts with",
} as const;

/**
 * True when condition builders offer the virtual "starts with" operator for a
 * field of `fieldType`: exactly the types whose "form"-mode set offers
 * `$regex` (string-ish types) — startsWith rides along with contains.
 */
export function offersStartsWithOperator(fieldType: string | undefined): boolean {
    if (fieldType === undefined) return false;
    return (FILTER_OPERATOR_KEYS_PER_FIELD_TYPE[fieldType] ?? FALLBACK_FILTER_OPERATOR_KEYS).includes("$regex");
}

const REGEX_METACHARACTERS = "\\^$.*+?()[]{}|";

/** Escape regex metacharacters so `text` matches literally inside a pattern. */
export function escapeRegexLiteral(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The stored `$regex` pattern for a "starts with" `prefix`: anchored, with the
 * prefix escaped to match literally. Inverse of {@link parseStartsWithRegexPrefix}.
 */
export function buildStartsWithRegex(prefix: string): string {
    return `^${escapeRegexLiteral(prefix)}`;
}

/**
 * The literal prefix when `pattern` is an anchored PURE literal — `^` followed
 * only by non-metacharacters and escapes {@link escapeRegexLiteral} produces —
 * undefined otherwise (unescaped metacharacters, character-class escapes like
 * `\d`, an empty remainder). Builders map only recognized patterns back to the
 * virtual "starts with" operator; every other regex must keep rendering as the
 * raw `$regex` condition so hand-written patterns are never destroyed.
 */
export function parseStartsWithRegexPrefix(pattern: string): string | undefined {
    if (!pattern.startsWith("^") || pattern.length < 2) return undefined;
    const remainder = pattern.slice(1);
    let prefix = "";
    for (let i = 0; i < remainder.length; i++) {
        const char = remainder[i];
        if (char === "\\") {
            const next = remainder[i + 1];
            // Only escapes of metacharacters are literal — `\d`, `\w`, … are classes.
            if (next === undefined || !REGEX_METACHARACTERS.includes(next)) return undefined;
            prefix += next;
            i++;
        } else if (REGEX_METACHARACTERS.includes(char)) {
            return undefined;
        } else {
            prefix += char;
        }
    }
    return prefix;
}

/**
 * Operator set per field type ("form" mode). Types not listed fall back to
 * {@link FALLBACK_FILTER_OPERATOR_KEYS}. Array order is the offered order.
 *
 * `$exists` membership additionally requires the field to be optional — a
 * required field always exists. {@link filterOperatorKeysForField} applies that
 * gate (and the backwards-reference-list exception); type-only consumers gate it
 * on `field.optional` themselves.
 */
export const FILTER_OPERATOR_KEYS_PER_FIELD_TYPE: Record<string, readonly FilterOperatorKey[]> = {
    "block": ["$eq", "$exists"],
    "boolean": ["$eq", "$ne"],
    "hid": ["$eq", "$in", "$exists"],
    "string": ["$eq", "$regex", "$exists"],
    "serial": ["$eq", "$regex"],
    "enumeration": ["$in", "$exists"],
    // `$eq` matches a single referenced hid directly — simpler than `$in`
    // (whose value field is an array) when filtering by one reference, e.g.
    // `createdBy $eq {{context(currentUser:/currentUser)}}`.
    "reference": ["$eq", "$in", "$exists"],
    "number": ["$eq", "$gt", "$gte", "$lt", "$lte", "$exists"],
    "percentage": ["$eq", "$gt", "$gte", "$lt", "$lte", "$exists"],
    "date": ["$gt", "$lt", "$exists"],
    "dateOnly": ["$eq", "$gt", "$lt", "$exists"],
    "phone": ["$eq", "$regex", "$exists"],
    "multiple": ["$in"],
    // Composite parent — filter forms offer its COMPONENTS (amount/unit),
    // never the object itself; see FilterFormSchema's composite handling.
    "measure": [],
    // Composite parent too. The form offers only the parts named in
    // COMPOSITE_FIELD_TYPES (start, end, allDay), see compositeFields.ts.
    "dateRange": [],
};

/** "form"-mode fallback for field types without an entry above. */
export const FALLBACK_FILTER_OPERATOR_KEYS: readonly FilterOperatorKey[] = ["$eq"];

/** The full operator set every field accepts in "filter" mode. */
export const ALL_FILTER_OPERATOR_KEYS: readonly FilterOperatorKey[] =
    ["$eq", "$ne", "$in", "$regex", "$gt", "$lt", "$gte", "$lte", "$exists"];

/**
 * The operator keys a filter schema offers for a field of `fieldType` in the
 * given mode — the one composition rule both api and web consume. Membership
 * only: `$exists` still requires the field to be optional, and value-field
 * construction stays with the consumer.
 */
export function filterOperatorKeysForFieldType(fieldType: string, mode: FilterMode): readonly FilterOperatorKey[] {
    if (mode === "filter") {
        return ALL_FILTER_OPERATOR_KEYS;
    }
    return FILTER_OPERATOR_KEYS_PER_FIELD_TYPE[fieldType] ?? FALLBACK_FILTER_OPERATOR_KEYS;
}

/** The parts of a field definition the field-aware operator composition looks at. */
export interface FilterOperatorFieldShape {
    fieldType: string;
    optional?: boolean;
    /** A multiple's items: their definition, or a hid while still unresolved. */
    items?: unknown;
}

/**
 * True for a multiple of `referenceBackwards`: the virtual list of the records
 * that reference this one. It is looked up, never stored, so an empty list
 * simply means no record references this one. Entity schemas must still declare
 * it `optional: true`: the list carries no value on a create, and a required
 * multiple fails every create of the owning record.
 */
export function isBackwardsReferenceList(field: FilterOperatorFieldShape): boolean {
    const items = field.items;
    return field.fieldType === "multiple"
        && typeof items === "object" && items !== null
        && (items as { fieldType?: unknown }).fieldType === "referenceBackwards";
}

/**
 * The operator keys a filter schema offers for a concrete field — the per-type
 * set of {@link filterOperatorKeysForFieldType} with the `$exists` gate applied:
 * offered for optional fields, and for a backwards-reference list (see
 * {@link isBackwardsReferenceList}), where it means "has / has no referencing
 * record" and forms offer it next to `$in`. The list keeps `$exists` even
 * without its (required) `optional` flag, as robustness — that flag is still
 * needed for creates.
 */
export function filterOperatorKeysForField(field: FilterOperatorFieldShape, mode: FilterMode): readonly FilterOperatorKey[] {
    const typeKeys = filterOperatorKeysForFieldType(field.fieldType, mode);
    if (isBackwardsReferenceList(field)) {
        return typeKeys.includes("$exists") ? typeKeys : [...typeKeys, "$exists"];
    }
    return field.optional === true ? typeKeys : typeKeys.filter((key) => key !== "$exists");
}

/** True for a `{ $op: … }` operator map (every key is an operator) — as
 *  opposed to a short-form literal value or a nested document-equality
 *  object. Shared by the engine's loose comparison and the web filter/
 *  condition builders' short-form normalization. */
export function isOperatorObject(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const keys = Object.keys(value);
    return keys.length > 0 && keys.every(key => key.startsWith("$"));
}
