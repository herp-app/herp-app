import _ from "lodash";
import type { IFilter, ISchemaSearchConfig } from "herp-types";
import type BaseCollection from "../fields/BaseCollection.js";
import type SchemaBase from "../schemas/SchemaBase.js";
import type { SearchDocument, SearchIndexSchema } from "./SearchEngine.js";
import { eachFieldDeep, populateByLevel, populateByPath } from "../schemas/SchemaUtils.js";

/**
 * Reference fields excluded from population by default. The audit fields point
 * to full user records whose populated data would bloat every document.
 * They are kept out of the index entirely.
 */
const DEFAULT_EXCLUDE_PATHS = ["createdBy", "updatedBy"];

/** Meilisearch index name for a content type, e.g. `content__system__products`. */
export function indexNameFor(bundle: string, entity: string): string {
    return `content__${bundle}__${entity}`;
}

/**
 * Paths excluded from the index document: the default audit references plus any
 * `indexed: false` entry in the entity's search config. These are neither
 * populated (avoids pulling heavy referenced data) nor kept in the document.
 */
export function excludedPaths(search: ISchemaSearchConfig | undefined): string[] {
    const optedOut = (search?.fields ?? []).filter((f) => f.indexed === false).map((f) => f.path);
    return _.uniq([...DEFAULT_EXCLUDE_PATHS, ...optedOut]);
}

/** The `_type` carried on each indexed document, e.g. `system__products`. */
export function searchTypeFor(bundle: string, entity: string): string {
    return `${bundle}__${entity}`;
}

/**
 * Extract bundle and entity from a content hid
 * (`Content__<bundle>__<entity>.<hex>`).
 */
export function parseContentHid(hid: string): { bundle: string; entity: string } | undefined {
    const [type] = hid.split(".");
    const parts = type.split("__");
    if (parts[0] !== "Content" || parts.length < 3) {
        return undefined;
    }
    return { bundle: parts[1], entity: parts[2] };
}

/**
 * Derive the engine index settings from an entity's search config.
 *
 * `searchable` defaults to all attributes (`["*"]`) unless specific paths opt in.
 * `filterable`/`sortable` must be declared explicitly (a Meilisearch requirement),
 * so they come from the per-path `fields` entries; the identity/tenant meta
 * attributes are always filterable so ACL/tenant filters work.
 */
export function buildIndexSchema(search: ISchemaSearchConfig | undefined, datePaths: Array<string> = []): SearchIndexSchema {
    const fields = search?.fields ?? [];
    const searchableOptIn = fields.filter((f) => f.searchable === true).map((f) => f.path);
    const filterable = fields.filter((f) => f.indexed !== false && f.filterable !== false).map((f) => f.path);
    const sortable = fields.filter((f) => f.indexed !== false && f.sortable === true).map((f) => f.path);
    const exact = fields.filter((f) => f.indexed !== false && f.as === "exact").map((f) => f.path);
    // Numeric companions for date-typed paths (see DATE_TS_SUFFIX): Meilisearch
    // compares ranges numerically only, so range filters run on `<path>__ts`.
    const dateCompanions = datePaths.map((path) => path + DATE_TS_SUFFIX);
    return {
        searchableAttributes: searchableOptIn.length > 0 ? searchableOptIn : ["*"],
        filterableAttributes: _.uniq(["_hid", "_type", "_tenant", "tenant", ...filterable, ...dateCompanions]),
        sortableAttributes: _.uniq([...sortable, ...sortable.filter((path) => datePaths.includes(path)).map((path) => path + DATE_TS_SUFFIX)]),
        exactAttributes: _.uniq(exact),
    };
}

/** Suffix of the numeric epoch companion attribute indexed for date paths. */
export const DATE_TS_SUFFIX = "__ts";

/** Dotted paths of date-typed fields (`date` / `dateOnly`) in an entity schema. */
export function dateFieldPaths(schema: SchemaBase | undefined): Array<string> {
    if (!schema) return [];
    const paths: Array<string> = [];
    eachFieldDeep(schema, (path, _fieldName, field) => {
        const fieldType = (field as { fieldType?: string } | undefined)?.fieldType;
        if (fieldType === "date" || fieldType === "dateOnly") {
            paths.push(path.join("."));
        }
    });
    return paths;
}

/** Epoch millis of a date value in either storage form; undefined when unparseable. */
function epochOf(value: unknown): number | undefined {
    if (value instanceof Date) {
        return isNaN(value.getTime()) ? undefined : value.getTime();
    }
    if (typeof value === "string" && value) {
        // "YYYY-MM-DD" counts as UTC midnight — consistent for comparisons.
        const parsed = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00Z" : value);
        return isNaN(parsed) ? undefined : parsed;
    }
    return undefined;
}

/**
 * Rewrite range operators on date-typed paths onto their numeric `__ts`
 * companion (with epoch values); equality stays on the original attribute.
 * Recurses through `$and`/`$or`/`$nor`. Non-date keys pass through untouched.
 */
export function rewriteDateRangeFilters(filter: IFilter | undefined, datePaths: Array<string>): IFilter | undefined {
    if (!filter?.fields || datePaths.length === 0) return filter;

    const RANGE_OPS = new Set(["$gt", "$gte", "$lt", "$lte"]);

    const rewriteFields = (fields: Record<string, unknown>): Record<string, unknown> => {
        const output: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(fields)) {
            if ((key === "$and" || key === "$or" || key === "$nor") && Array.isArray(value)) {
                output[key] = value.map((branch) => rewriteFields(branch as Record<string, unknown>));
                continue;
            }
            if (!datePaths.includes(key) || !value || typeof value !== "object" || Array.isArray(value)) {
                output[key] = value;
                continue;
            }
            const kept: Record<string, unknown> = {};
            const ranged: Record<string, unknown> = {};
            for (const [op, opValue] of Object.entries(value as Record<string, unknown>)) {
                if (RANGE_OPS.has(op)) {
                    const epoch = epochOf(opValue);
                    if (epoch !== undefined) {
                        ranged[op] = epoch;
                        continue;
                    }
                }
                kept[op] = opValue;
            }
            if (Object.keys(kept).length > 0) output[key] = kept;
            if (Object.keys(ranged).length > 0) output[key + DATE_TS_SUFFIX] = ranged;
        }
        return output;
    };

    return { ...filter, fields: rewriteFields(filter.fields as Record<string, unknown>) as IFilter["fields"] };
}

/**
 * Build the index document for a content entity: its (reference-inlined) field
 * values plus `_hid`, `_type` and `_tenant`. References are resolved
 * `populateByLevel` deep (default 1) so nested fields are searchable/filterable;
 * additional `populateByPath` entries reach selected deeper references.
 */
export async function buildSearchDocument(
    content: BaseCollection,
    search: ISchemaSearchConfig | undefined,
    type: string,
): Promise<SearchDocument> {
    const level = search?.populateByLevel ?? 1;
    const exclude = excludedPaths(search);
    const values = await populateByLevel({
        maxLevel: level,
        data: content,
        exclude: exclude.map((p) => p.split(".")),
    });

    if (search?.populateByPath?.length) {
        const byPath = await populateByPath({ populate: search.populateByPath, data: content });
        for (const path of search.populateByPath) {
            _.set(values as object, path, _.get(byPath, path));
        }
    }

    // Drop excluded paths entirely — they must not appear in the index document.
    for (const path of exclude) {
        _.unset(values as object, path);
    }

    const doc: SearchDocument = {
        ...values,
        _hid: String(values._hid),
        _type: type,
    };

    // Numeric epoch companions for date-typed paths, so range filters work
    // (Meilisearch compares `>`/`<` numerically only).
    for (const path of dateFieldPaths(content.schema)) {
        const value = _.get(values, path);
        const epoch = epochOf(value);
        if (epoch !== undefined) {
            const segments = path.split(".");
            segments[segments.length - 1] = segments[segments.length - 1] + DATE_TS_SUFFIX;
            _.set(doc, segments, epoch);
        }
    }

    // Tenant is a scoping reference, not search content. Collapse it to its hid
    // (it would otherwise be inlined as a full object — bloating the doc and
    // breaking the `tenant`/`_tenant` equality filter the resolver applies).
    const tenantHid = hidOf(values.tenant);
    if (tenantHid) {
        doc.tenant = tenantHid;
        doc._tenant = tenantHid;
    } else {
        delete (doc as Record<string, unknown>).tenant;
    }
    return doc;
}

/** Extract a hid string from a value that may be a hid string or a populated object. */
function hidOf(value: unknown): string | undefined {
    if (typeof value === "string") {
        return value;
    }
    if (value && typeof value === "object") {
        const inner = (value as { _hid?: unknown })._hid;
        if (typeof inner === "string") {
            return inner;
        }
        if (inner && typeof inner === "object") {
            return hidOf(inner);
        }
    }
    return undefined;
}
