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

function numberOr(value: unknown, fallback: number): number {
    return typeof value === "number" ? value : fallback;
}

/**
 * Checks an override against the inherited entry. An owning record may REFINE
 * what it inherits — never widen it, and never change what kind of thing it is.
 *
 * Allowed: a narrower `reference.filter`, a subset of `items`, tighter numeric
 * bounds, optional → required, plus label and description.
 * Rejected: a different `fieldType`, a different reference target, extra
 * enumeration items, looser bounds, required → optional.
 *
 * Filter narrowing cannot be decided generically (is one mongo filter narrower
 * than another?), so a `reference.filter` is accepted as authored — the checks
 * here cover what is structurally decidable, which is what keeps a category's
 * attribute comparable across products (and therefore aggregatable in filters).
 */
export function narrowingViolations(inherited: IField, own: IField): Array<Omit<ISchemaCompositionConflict, "key">> {
    const out: Array<Omit<ISchemaCompositionConflict, "key">> = [];

    if (inherited.fieldType !== own.fieldType) {
        out.push({
            property: "fieldType",
            reason: `type "${own.fieldType}" differs from the inherited "${inherited.fieldType}" — an inherited field may be narrowed, not replaced`,
        });
        return out; // everything below compares like with like
    }

    const inheritedReference = asRecord((inherited as { reference?: unknown }).reference);
    const ownReference = asRecord((own as { reference?: unknown }).reference);
    if (inheritedReference?.type && ownReference?.type && inheritedReference.type !== ownReference.type) {
        out.push({
            property: "reference.type",
            reason: `points at "${String(ownReference.type)}" instead of the inherited "${String(inheritedReference.type)}"`,
        });
    }

    const inheritedItems = asRecord((inherited as { items?: unknown }).items);
    const ownItems = asRecord((own as { items?: unknown }).items);
    // Enumeration items are a key → label map; a refinement may only drop entries.
    if (inherited.fieldType === "enumeration" && inheritedItems && ownItems) {
        const extra = Object.keys(ownItems).filter(key => !(key in inheritedItems));
        if (extra.length > 0) {
            out.push({
                property: "items",
                reason: `adds the option${extra.length > 1 ? "s" : ""} ${extra.map(k => `"${k}"`).join(", ")}, which the inherited field does not offer`,
            });
        }
    }
    // A list may narrow its items, but not change what it holds.
    if (inherited.fieldType === "multiple" && inheritedItems?.fieldType && ownItems?.fieldType
        && inheritedItems.fieldType !== ownItems.fieldType) {
        out.push({
            property: "items.fieldType",
            reason: `holds "${String(ownItems.fieldType)}" instead of the inherited "${String(inheritedItems.fieldType)}"`,
        });
    }

    if (inherited.optional !== true && own.optional === true) {
        out.push({
            property: "optional",
            reason: "makes an inherited required field optional",
        });
    }

    const inheritedOptions = asRecord(inherited.options);
    const ownOptions = asRecord(own.options);
    if (inheritedOptions && ownOptions) {
        if (typeof inheritedOptions.min === "number"
            && numberOr(ownOptions.min, -Infinity) < inheritedOptions.min) {
            out.push({ property: "options.min", reason: `allows less than the inherited minimum of ${inheritedOptions.min}` });
        }
        if (typeof inheritedOptions.max === "number"
            && numberOr(ownOptions.max, Infinity) > inheritedOptions.max) {
            out.push({ property: "options.max", reason: `allows more than the inherited maximum of ${inheritedOptions.max}` });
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
            conflicts.push({ key, ...violations[0] });
            continue; // inherited wins
        }

        // A legal refinement: the own definition replaces the inherited one, but
        // keeps its identity so both sides address the same field.
        schema[key] = { ...(inheritedEntry as object), ...(definition as object) } as ISchema[string];
    }

    return { schema, conflicts };
}
