import type { IField } from "../IFields.js";
import type { ISchema } from "../ISchema.js";

/** An own entry that overrides an inherited one in a way that is not a narrowing. */
export interface ISchemaCompositionConflict {
    /** The entry key defined on both sides. */
    key: string;
    /** What the override changed illegally, e.g. `fieldType` or `items`. */
    property: string;
    /** Readable reason, suitable for a validation message. */
    reason: string;
}

export interface ISchemaComposition {
    /** Inherited entries with legal refinements applied on top. */
    schema: ISchema;
    /** Illegal overrides. Empty when the composition is clean. */
    conflicts: Array<ISchemaCompositionConflict>;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

/**
 * The effective entry a refinement produces: the own definition overrides what
 * it STATES, everything it omits stays inherited. This holds one level deep for
 * `reference` and `options` too — an own `reference: { filter }` narrows the
 * filter without losing the inherited target, an own `options: { max }`
 * tightens the maximum without dropping the inherited minimum.
 *
 * The one deliberate exception: enumeration `items` replace as a whole,
 * because offering FEWER options is the refinement — merging would resurrect
 * exactly the entries the override dropped.
 */
export function mergeSchemaEntry(inherited: IField, own: IField): IField {
    const merged: Record<string, unknown> = { ...(inherited as object), ...(own as object) };

    const inheritedReference = asRecord((inherited as { reference?: unknown }).reference);
    const ownReference = asRecord((own as { reference?: unknown }).reference);
    if (inheritedReference && ownReference) {
        merged.reference = { ...inheritedReference, ...ownReference };
    }

    const inheritedOptions = asRecord(inherited.options);
    const ownOptions = asRecord(own.options);
    if (inheritedOptions && ownOptions) {
        merged.options = { ...inheritedOptions, ...ownOptions };
    }

    const inheritedItems = asRecord((inherited as { items?: unknown }).items);
    const ownItems = asRecord((own as { items?: unknown }).items);
    if (inherited.fieldType === "multiple" && inheritedItems && ownItems) {
        merged.items = mergeSchemaEntry(inheritedItems as IField, ownItems as IField);
    }

    return merged as IField;
}

/**
 * Checks an override against the inherited entry. An owning record may REFINE
 * what it inherits — never widen it, and never change what kind of thing it is.
 *
 * The comparison runs against the EFFECTIVE entry (see `mergeSchemaEntry`), so
 * omitting a property is never a widening — omitted means inherited. What is
 * checked is only what the override actually states.
 *
 * Allowed: a narrower `reference.filter`, a subset of enumeration `items`,
 * tighter numeric bounds, optional → required, plus label and description.
 * Rejected: a different `fieldType`, a different reference target, extra
 * enumeration items, looser bounds, required → optional, dropping `unique` —
 * each violation is reported, not just the first.
 *
 * Filter narrowing cannot be decided generically (is one mongo filter narrower
 * than another?), so a `reference.filter` is accepted as authored — the checks
 * here cover what is structurally decidable, which is what keeps a category's
 * attribute comparable across products (and therefore aggregatable in filters).
 */
export function narrowingViolations(inherited: IField, own: IField): Array<Omit<ISchemaCompositionConflict, "key">> {
    const out: Array<Omit<ISchemaCompositionConflict, "key">> = [];
    const effective = mergeSchemaEntry(inherited, own);

    if (inherited.fieldType !== effective.fieldType) {
        out.push({
            property: "fieldType",
            reason: `type "${effective.fieldType}" differs from the inherited "${inherited.fieldType}" — an inherited field may be narrowed, not replaced`,
        });
        return out; // everything below compares like with like
    }

    const inheritedReference = asRecord((inherited as { reference?: unknown }).reference);
    const effectiveReference = asRecord((effective as { reference?: unknown }).reference);
    if (inheritedReference?.type && effectiveReference?.type && inheritedReference.type !== effectiveReference.type) {
        out.push({
            property: "reference.type",
            reason: `points at "${String(effectiveReference.type)}" instead of the inherited "${String(inheritedReference.type)}"`,
        });
    }

    const inheritedItems = asRecord((inherited as { items?: unknown }).items);
    const effectiveItems = asRecord((effective as { items?: unknown }).items);
    // Enumeration items are a key → label map; a refinement may only drop entries.
    if (inherited.fieldType === "enumeration" && inheritedItems && effectiveItems) {
        const extra = Object.keys(effectiveItems).filter(key => !Object.hasOwn(inheritedItems, key));
        if (extra.length > 0) {
            out.push({
                property: "items",
                reason: `adds the option${extra.length > 1 ? "s" : ""} ${extra.map(k => `"${k}"`).join(", ")}, which the inherited field does not offer`,
            });
        }
    }
    // A list refines through its items — the same rules apply one level down.
    const ownItems = asRecord((own as { items?: unknown }).items);
    if (inherited.fieldType === "multiple" && inheritedItems && ownItems) {
        out.push(...narrowingViolations(inheritedItems as IField, ownItems as IField)
            .map(violation => ({ ...violation, property: `items.${violation.property}` })));
    }

    if (inherited.optional !== true && effective.optional === true) {
        out.push({
            property: "optional",
            reason: "makes an inherited required field optional",
        });
    }

    if (inherited.unique === true && effective.unique !== true) {
        out.push({
            property: "unique",
            reason: "drops the inherited uniqueness constraint",
        });
    }

    const inheritedOptions = asRecord(inherited.options);
    const effectiveOptions = asRecord(effective.options);
    if (inheritedOptions && effectiveOptions) {
        if (typeof inheritedOptions.min === "number" && typeof effectiveOptions.min === "number"
            && effectiveOptions.min < inheritedOptions.min) {
            out.push({ property: "options.min", reason: `allows less than the inherited minimum of ${inheritedOptions.min}` });
        }
        if (typeof inheritedOptions.max === "number" && typeof effectiveOptions.max === "number"
            && effectiveOptions.max > inheritedOptions.max) {
            out.push({ property: "options.max", reason: `allows more than the inherited maximum of ${inheritedOptions.max}` });
        }

        // A vocabulary's allowed-terms subset may only shrink: the inherited
        // set (absent or EMPTY = the whole list) bounds every refinement,
        // which keeps a category's values comparable across records.
        const inheritedAllowed = inheritedOptions.allowedTerms;
        const effectiveAllowed = effectiveOptions.allowedTerms;
        if (Array.isArray(inheritedAllowed) && inheritedAllowed.length > 0 && Array.isArray(effectiveAllowed)) {
            if (effectiveAllowed.length === 0) {
                // Empty means unset means "every term" — that is the maximal
                // widening, not the maximal narrowing.
                out.push({
                    property: "options.allowedTerms",
                    reason: "drops the inherited restriction of the allowed values",
                });
            }
            const extra = effectiveAllowed.filter(term => !inheritedAllowed.includes(term));
            if (extra.length > 0) {
                out.push({
                    property: "options.allowedTerms",
                    reason: `allows the term${extra.length > 1 ? "s" : ""} ${extra.map(term => `"${String(term)}"`).join(", ")}, which the inherited field does not offer`,
                });
            }
        }
    }

    return out;
}

/**
 * Composes an inherited schema with an owning record's own entries.
 *
 * A record may ADD entries and REFINE inherited ones — a product type says
 * "signs have a material", a product narrows that to "aluminium composite
 * only". What it may not do is change what an inherited field IS: keeping the
 * type and target stable is what lets one category's attribute stay comparable
 * across all its products, which every aggregate filter depends on.
 *
 * Conflicts are REPORTED, not thrown: the write path rejects them, while a read
 * path stays tolerant — an inherited definition that arrived later must never
 * make an existing record unreadable. On conflict the inherited entry wins.
 */
export function composeEffectiveSchema(inherited: ISchema | undefined, own: ISchema | undefined): ISchemaComposition {
    const base = inherited ?? {};
    const extra = own ?? {};
    const conflicts: Array<ISchemaCompositionConflict> = [];

    const schema: ISchema = { ...base };
    for (const [key, definition] of Object.entries(extra)) {
        const inheritedEntry = base[key];
        if (!inheritedEntry) {
            schema[key] = definition; // a new entry
            continue;
        }

        const violations = narrowingViolations(inheritedEntry as IField, definition as IField);
        if (violations.length > 0) {
            conflicts.push(...violations.map(violation => ({ key, ...violation })));
            continue; // inherited wins
        }

        schema[key] = mergeSchemaEntry(inheritedEntry as IField, definition as IField) as ISchema[string];
    }

    return { schema, conflicts };
}
