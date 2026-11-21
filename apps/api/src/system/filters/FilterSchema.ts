import type { ISchema, ISchemaValidationOptions } from "../schemas/ISchema.js";
import type { IField } from "../fields/Field.js";
import type { IFilter } from "./Filter.js";
import Schema from "../schemas/Schema.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import Filter from "./Filter.js";
import { getFiltersForField } from "./FilterUtils.js";
import _ from "lodash";

/**
 * @file The filter schema of a content schema: per field the condition operators a filter may
 * use, the `_hid` identity, nested `$or` / `$and` and the `$text` pseudo-field. Building a
 * request filter against it validates the conditions and converts their values like the fields
 * themselves (references to hids) — the storage adapter and the in-memory lists only accept
 * filters built here. A condition on a path it does not know is dropped, so `isKnownPath` tells
 * a caller with a configured path whether its condition would count.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Full-text pseudo-field, only meaningful at the top level of a filter. */
const TEXT_FIELD: ISchema[string] = {
    type: "field",
    fieldType: "document",
    name: "$text",
    label: "Fulltext",
    bundle: BUNDLE,
    optional: true,
    fields: {
        $search: { type: "field", fieldType: "string", bundle: BUNDLE, name: "search", label: "Search", optional: true },
        $language: { type: "field", fieldType: "string", bundle: BUNDLE, name: "language", label: "Language", description: "ISO 639-1 (Two letter codes)", optional: true },
        $caseSensitive: { type: "field", fieldType: "boolean", bundle: BUNDLE, name: "caseSensetive", label: "Case Sensetive", optional: true },
        $diacriticSensitive: { type: "field", fieldType: "boolean", bundle: BUNDLE, name: "diacriticSensetive", label: "Diacritic Sensetive", optional: true },
    },
} as ISchema[string];

/**
 * Logical-operator nesting depth present in a filter's `fields` payload.
 * `{}` → 0, `{$or:[{a},{b}]}` → 1, `{$or:[{$and:[…]}]}` → 2, … Used to grow the
 * schema just deep enough to validate the incoming filter (see {@link FilterSchema.build}).
 */
function logicalDepth(fields: unknown): number {
    if (!fields || typeof fields !== "object") {
        return 0;
    }
    let max = 0;
    for (const key of ["$or", "$and"] as const) {
        const branches = (fields as Record<string, unknown>)[key];
        if (Array.isArray(branches)) {
            for (const branch of branches) {
                max = Math.max(max, 1 + logicalDepth(branch));
            }
        }
    }
    return max;
}


/** A filter document read with the meaning of its empty sets (see {@link readEmptySets}). */
type EmptySetsRead = { fields: Record<string, unknown> } | { never: string };

/**
 * A filter document read with Mongo's (and mingo's) meaning of an empty `$in`: it matches
 * nothing. The build drops `[]` like any empty `multiple`, and the condition with it, so an
 * empty set used to match EVERY record. Read before the build instead: a condition on an empty
 * set makes its document match nothing — such a document falls out of an `$or` and takes an
 * `$and` with it — and `$not` of an empty set holds for every record and goes. Whatever still
 * matches nothing reaches the top, where `never` names a condition key carrying it. Keys that
 * are no condition of the schema (`isCondition`) are left to the build, which drops them.
 */
function readEmptySets(fields: Record<string, unknown>, isCondition: (key: string) => boolean): EmptySetsRead {
    const isEmptySet = (value: unknown): boolean => Array.isArray(value) && value.length === 0;
    const read: Record<string, unknown> = {};
    for (const [key, condition] of Object.entries(fields)) {
        if ((key === "$or" || key === "$and") && Array.isArray(condition)) {
            const branches: Array<unknown> = [];
            let never: string | undefined;
            for (const branch of condition) {
                if (!_.isPlainObject(branch)) {
                    branches.push(branch);
                    continue;
                }
                const branchRead = readEmptySets(branch as Record<string, unknown>, isCondition);
                if ("fields" in branchRead) {
                    branches.push(branchRead.fields);
                } else if (key === "$and") {
                    return branchRead;
                } else {
                    never ??= branchRead.never;
                }
            }
            if (never !== undefined && branches.length === 0) {
                return { never };
            }
            read[key] = branches;
            continue;
        }
        if (isCondition(key) && _.isPlainObject(condition)) {
            const operators = { ...(condition as Record<string, unknown>) };
            if (isEmptySet(operators.$in)) {
                return { never: key };
            }
            if (_.isPlainObject(operators.$not) && isEmptySet((operators.$not as Record<string, unknown>).$in)) {
                delete operators.$not;
            }
            read[key] = operators;
            continue;
        }
        read[key] = condition;
    }
    return { fields: read };
}


class FilterSchema extends Schema {

    /** Per-field-path filter sub-schemas derived from the content schema (e.g.
     *  `responsible` → `{ $eq, $in, $exists }`). Reused both at the top level and
     *  inside every `$or`/`$and` branch document. */
    private readonly _fieldFilters: ISchema = {};
    /** Dotted paths of `dynamicDocumentValues` fields — conditions BELOW them
     *  address runtime-schema entries and are accepted dynamically. */
    private readonly _dynamicValuePrefixes: Array<string> = [];
    /** Logical-operator nesting depth the loaded schema currently supports.
     *  Grows additively as deeper filters are seen (a deeper schema is a
     *  superset, so it never needs to shrink). */
    private _loadedDepth = -1;

    constructor(contentSchema: Schema) {
        super("Filter" + contentSchema.name);

        // The record IDENTITY is filterable even though `_hid` is no schema
        // field (like the synthetic `$text`): `_hid: {$in: [...]}` drives
        // e.g. reference-option scoping from a prepared hid list. The
        // adapter renames `_hid` → `_id` including inside operators.
        this._fieldFilters["_hid"] = {
            type: "field",
            fieldType: "document",
            name: "_hid",
            label: "Hid",
            bundle: BUNDLE,
            optional: true,
            fields: getFiltersForField({
                _hid: `FilterField.${contentSchema.name}._hid`,
                type: "field",
                bundle: BUNDLE,
                fieldType: "hid",
                idType: contentSchema.name,
                name: "_hid",
                label: "Hid",
                optional: true,
            } as unknown as IField),
        };

        // go through every field of the given schema to generate per-field filters
        eachFieldDeep(contentSchema, (path, fieldName, field) => {
            // filtering keyValue fields is not supported right now -> needs implementation
            if (field.fieldType === "keyValue") {
                return;
            }

            // After the Hid-string refactor, primitive hid strings flow through
            // eachFieldDeep where IField objects are expected; skip those non-Field
            // entries instead of trying to build filters for them.
            if (typeof field === "string" || !field || typeof (field as IField).fieldType !== "string") {
                return;
            }

            // A values field's ENTRIES only exist at runtime — conditions on
            // its dotted sub-paths are registered lazily in `build` (see
            // `_registerDynamicPaths`). Collect the prefix here.
            if (field.fieldType === "dynamicDocumentValues") {
                this._dynamicValuePrefixes.push(path.join("."));
            }

            this._fieldFilters[path.join(".")] = {
                type: "field",
                fieldType: "document",
                name: field.name,
                label: field.label,
                bundle: BUNDLE,
                optional: true,
                fields: getFiltersForField(field),
            };
        });

        // Start with no logical operators; build() grows the schema to match the
        // actual `$or`/`$and` nesting in the incoming filter.
        this._loadFields(0);
    }

    /**
     * Field map for a filter document at the given logical-operator depth:
     * every per-field filter plus — while `depth >= 1` — `$or` / `$and`, each an
     * array of nested filter documents one level shallower. This is what makes
     * arbitrarily nested `$or`/`$and` validate (and reference values inside them
     * convert to mongo ids, since both are schema-driven).
     */
    private _branchFields(depth: number): ISchema {
        const fields: ISchema = { ...this._fieldFilters };
        if (depth >= 1) {
            fields["$or"] = this._logicalField("$or", depth);
            fields["$and"] = this._logicalField("$and", depth);
        }
        return fields;
    }

    /** A `$or` / `$and` field: an array of filter-document branches at `depth - 1`. */
    private _logicalField(name: "$or" | "$and", depth: number): ISchema[string] {
        return {
            type: "field",
            fieldType: "multiple",
            bundle: BUNDLE,
            name,
            label: name,
            optional: true,
            items: {
                type: "field",
                fieldType: "document",
                bundle: BUNDLE,
                name: "branch",
                label: "Branch",
                optional: true,
                fields: this._branchFields(depth - 1),
            },
        } as ISchema[string];
    }

    /** (Re)load the top-level `fields` document for the given logical depth. */
    private _loadFields(depth: number): void {
        this.load({
            fields: {
                type: "field",
                fieldType: "document",
                name: "fields",
                label: "Fields",
                bundle: BUNDLE,
                fields: {
                    ...this._branchFields(depth),
                    $text: TEXT_FIELD,
                },
            },
        });
        this._loadedDepth = depth;
    }


    /**
     * Registers filter entries for condition keys BELOW a values field —
     * `variationValues.color`, incl. group members like
     * `variationValues.printJobs.placement`. The entries only exist in the
     * runtime schema of whatever record the row references, so they cannot be
     * derived here: the path is accepted structurally, its VALUES are typed
     * `unknown` (full operator set, passed through untouched — the storage
     * contract keeps hids as plain strings, so nothing must convert). Keys
     * outside a values prefix stay strictly rejected. Returns true when a new
     * path was added and the loaded schema must be rebuilt.
     */
    private _registerDynamicPaths(fields: unknown): boolean {
        if (!fields || typeof fields !== "object") {
            return false;
        }
        let added = false;
        for (const [key, value] of Object.entries(fields as Record<string, unknown>)) {
            if (key === "$or" || key === "$and") {
                if (Array.isArray(value)) {
                    for (const branch of value) {
                        added = this._registerDynamicPaths(branch) || added;
                    }
                }
                continue;
            }
            if (this._fieldFilters[key]) { continue; }
            if (!this._dynamicValuePrefixes.some(prefix => key.startsWith(`${prefix}.`))) { continue; }

            this._fieldFilters[key] = {
                type: "field",
                fieldType: "document",
                name: key,
                label: key,
                bundle: BUNDLE,
                optional: true,
                fields: getFiltersForField({
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "unknown",
                    name: key,
                    label: key,
                    optional: true,
                } as unknown as IField),
            };
            added = true;
        }
        return added;
    }

    /**
     * Whether `path` is a condition key this filter accepts: a field path of the content schema,
     * `_hid`, or a path below a dynamic document values field. A key it does not accept is left out
     * of the built filter without a word — which widens the filter — so code holding a configured
     * path (not one a user just picked from the schema) asks here first.
     */
    public isKnownPath(path: string): boolean {
        return this._fieldFilters[path] !== undefined
            || this._dynamicValuePrefixes.some((prefix) => path.startsWith(`${prefix}.`));
    }

    build(data: IFilter, dataBeforeUpdate?: IFilter, options?: ISchemaValidationOptions): Filter {
        // Grow the schema to whatever `$or`/`$and` nesting the payload needs.
        // Cached per content type by FilterService, so this is additive across
        // requests and only re-loads when a deeper filter is first seen.
        const depth = Math.max(
            logicalDepth(data?.fields),
            logicalDepth(dataBeforeUpdate?.fields),
        );
        // Both walks must always run — a short-circuit would skip registering
        // the before-filter's paths whenever the data-filter added one.
        const addedFromData = this._registerDynamicPaths(data?.fields);
        const addedFromBefore = this._registerDynamicPaths(dataBeforeUpdate?.fields);
        if (depth > this._loadedDepth || addedFromData || addedFromBefore) {
            this._loadFields(Math.max(depth, this._loadedDepth));
        }

        // Empty `$in` sets are read before the build drops them (see readEmptySets). A filter
        // matching nothing still builds as sent, so its conditions are validated as always.
        const emptySets = data?.fields
            ? readEmptySets(data.fields as Record<string, unknown>, (key) => this._fieldFilters[key] !== undefined)
            : undefined;
        const filterValues = super.build(emptySets && "fields" in emptySets ? { ...data, fields: emptySets.fields as IFilter["fields"] } : data, dataBeforeUpdate, options);

        // Fulltext search: `$text` is a schema pseudo-field whose optional
        // boolean sub-fields build to `null` when unset, which Mongo rejects
        // ("$caseSensitive had the wrong type"). Default them to valid booleans.
        // NOTE: `.values` is a getter returning a fresh deep clone on every
        // access, so we must capture it ONCE, mutate that object, and hand the
        // SAME reference to Filter — mutating `filterValues.values` inline (or
        // the BaseCollection itself, as before) is lost on the next `.values`.
        const built = filterValues.values as IFilter;
        // Matching nothing, the filter is the one empty set that says so to every reader — the
        // storage adapter and the mingo-backed lists alike.
        if (emptySets && "never" in emptySets) {
            built.fields = { [emptySets.never]: { $in: [] } } as IFilter["fields"];
        }
        const text = (built.fields as Record<string, any> | undefined)?.["$text"];
        if (text) {
            if (text.$caseSensitive === undefined || text.$caseSensitive === null) { text.$caseSensitive = false; }
            if (text.$diacriticSensitive === undefined || text.$diacriticSensitive === null) { text.$diacriticSensitive = true; }
        }
        return new Filter(built, this);
    }
}

export default FilterSchema;
