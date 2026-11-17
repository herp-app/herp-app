import type Field from "../fields/Field.js";
import type Schema from "../schemas/Schema.js";
import type { IFieldWithSubFields } from "../schemas/ISchema.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FilterService from "../filters/FilterService.js";
import { consoleError } from "../utils/helper.js";
import { CONTENT_TYPE_ROOT, referenceMultipleAccepts, typeFamilyOf, typeOfHidOrType } from "herp-types";

/**
 * @file The usage service. It finds the fields that can reference a content type and counts the
 * records that reference a content record, in all tenants and without read permissions. The
 * fields are references, referenceMultiple, assets, also in lists and documents, plus the dynamic
 * document values. A referenceMultiple that names no type can reference every content type. The
 * count guards deletes.
 */

/** One place where content of a target type can be referenced: a field path
 *  on an entity. */
export interface IReferenceFieldSite {
    bundle: string;
    entity: string;
    entityLabel: string;
    /** Dot path of the referencing field within the content document. Array
     *  levels (multiple) are transparent — mongo dot notation matches inside
     *  arrays, and `$eq` on an array path matches element-wise. */
    path: string;
    fieldLabel: string;
    /** True for a `dynamicDocumentValues` site: the path stores values of a
     *  RUNTIME schema, so which types it can reference is unknowable from the
     *  entity schema — the site is a potential match for ANY `Content__*`
     *  target and must be checked by VALUE (hid strings inside the stored
     *  object), not by a `$eq` path query. */
    dynamic?: boolean;
}

/** Assets are referenced by the dedicated `asset` field type. */
const ASSET_TARGET = "Content__system__assets";

/** Page size for the dynamic-site candidate scan (count and listing). */
export const DYNAMIC_SCAN_LIMIT = 200;

/** The configured values of a field instance that decide where it can point. */
interface IFieldValuesLike {
    fieldType?: string;
    reference?: { type?: string };
    /** Required by the field's own schema; unset or empty: any content entity. */
    references?: Array<{ type: string }>;
}

/**
 * All values stored at a dotted path, array levels transparent (the JS twin
 * of mongo dot-notation matching inside arrays). Shared by the count and the
 * listing so both match dynamic sites the same way.
 */
export function valuesAtPath(container: unknown, segments: string[]): unknown[] {
    if (segments.length === 0) { return [container]; }
    if (Array.isArray(container)) {
        return container.flatMap(item => valuesAtPath(item, segments));
    }
    if (container && typeof container === "object") {
        const next = (container as Record<string, unknown>)[segments[0]];
        return next === undefined ? [] : valuesAtPath(next, segments.slice(1));
    }
    return [];
}

/**
 * True when a stored dynamic value contains `hid` anywhere. The storage
 * contract is a flat object of runtime-schema values whose reference/asset
 * entries are PLAIN hid strings, with at most one repeatable-group level
 * (arrays of flat documents). The walk stays fully recursive so a deeper
 * shape still matches instead of silently escaping the delete guard.
 */
export function containsHid(value: unknown, hid: string): boolean {
    if (typeof value === "string") { return value === hid; }
    if (Array.isArray(value)) { return value.some(item => containsHid(item, hid)); }
    if (value && typeof value === "object") { return Object.values(value).some(item => containsHid(item, hid)); }
    return false;
}

/** True when a stored value at `site.path` references `hid` — the dynamic-site match. */
export function dynamicSiteMatches(values: unknown, site: IReferenceFieldSite, hid: string): boolean {
    return valuesAtPath(values, site.path.split(".")).some(value => containsHid(value, hid));
}

/**
 * Generic "used in" lookup support: for a target content type, every field
 * path across the entity schemas that can hold a reference to it —
 * `reference`, `referenceMultiple` (one naming no type: every content type),
 * `asset`, wrapped in `multiple` and/or nested in `document`/`block` fields.
 * References only ever live in these fields, so querying exactly these
 * (collection, path) sites is exhaustive for STATICALLY typed schemas.
 *
 * `dynamicDocumentValues` fields are the exception: they store a flat object
 * of values whose schema is resolved at runtime from a referenced record, and
 * reference/asset values inside it are plain hid strings. Those paths are
 * reported as `dynamic` sites (opt-in via `includeDynamic`) for every target,
 * and matching them means walking the stored value, not querying the path.
 *
 * Walked on demand from the in-memory schema INSTANCES — the resolved
 * sub-schemas of document/block/multiple fields — never from
 * `getDefinition()`, which for a document field is the raw configuration
 * with unresolved field hid strings and would hide every nested reference.
 * The result is always current with the designer; the caller
 * (UsageResolver) runs the actual queries through the Provider layer so
 * permissions apply per site.
 */
class UsageService {
    private static instance: UsageService;

    public static getInstance(): UsageService {
        if (!UsageService.instance) {
            UsageService.instance = new UsageService();
        }
        return UsageService.instance;
    }

    private constructor() {}

    /**
     * All sites whose reference target includes `targetType`
     * (e.g. "Content__system__assets", "Content__his__calculations").
     *
     * With `includeDynamic`, every `dynamicDocumentValues` path is added as a
     * `dynamic: true` site REGARDLESS of `targetType` — the runtime schema
     * could reference anything. Off by default so consumers that match sites
     * with plain `$eq` path queries (the "used in" listing) are not handed
     * sites that cannot be queried that way.
     */
    public collectReferenceSites(targetType: string, options?: { includeDynamic?: boolean }): IReferenceFieldSite[] {
        const sites: IReferenceFieldSite[] = [];
        for (const entity of EntityService.getInstance().getEntities().data) {
            const values = entity.values as { bundle?: unknown; name?: string; label?: string };
            const bundleHid = String(values.bundle ?? "");
            const bundle = BundleService.getInstance().getBundleById(bundleHid);
            if (!bundle || !values.name) { continue; }
            try {
                const schema = ContentService.getInstance().getContentSchemaByName(bundle.name, values.name);
                this._collectFromSchema(schema, [], targetType, options?.includeDynamic === true, (path, field, dynamic) => {
                    sites.push({
                        bundle: bundle.name,
                        entity: values.name as string,
                        entityLabel: String(values.label ?? values.name),
                        path,
                        fieldLabel: String(field.label || path),
                        ...(dynamic ? { dynamic: true } : {}),
                    });
                });
            } catch {
                // Entity without a built content schema — nothing to search.
            }
        }
        return sites;
    }

    /**
     * Total number of LIVE records that reference `hid`, counted system-level
     * across every reference site — all tenants, ignoring read permissions, so
     * no hidden reference is missed. Soft-deleted referencing records don't
     * count. Used as the authoritative guard before deleting a referenced
     * record (e.g. an asset): delete is only allowed at 0.
     *
     * The number is user-facing (callers report "used in N place(s)"), so the
     * count is exact and never short-circuits at the first hit. Semantics per
     * site: static sites count every matching record via the query stack;
     * dynamic sites count every record whose stored value CONTAINS the hid. A
     * record referencing the hid at two sites counts twice.
     */
    public async countUsages(hid: string): Promise<number> {
        const targetType = typeOfHidOrType(String(hid));
        if (typeFamilyOf(targetType) !== CONTENT_TYPE_ROOT) { return 0; }

        let total = 0;
        for (const site of this.collectReferenceSites(targetType, { includeDynamic: true })) {
            try {
                total += await this.countSiteUsages(site, hid);
            } catch (error) {
                // A site that cannot be queried contributes no count — but
                // never silently: this total guards deletes.
                consoleError(`UsageService: counting usages of "${hid}" at ${site.bundle}/${site.entity} "${site.path}" failed`, error);
            }
        }
        return total;
    }

    /**
     * The system-level match count of ONE site — the per-site building block
     * of {@link countUsages}, exposed so the "used in" listing can report the
     * same total next to its permission-scoped sample (hidden remainder).
     * Throws when the site cannot be queried; the caller decides how to log.
     */
    public async countSiteUsages(site: IReferenceFieldSite, hid: string): Promise<number> {
        return site.dynamic
            ? await this._countDynamicSiteUsages(site, hid)
            : await this._countStaticSiteUsages(site, hid);
    }

    /** Matches of a static (schema-typed) site: one `$eq` query on the path. */
    private async _countStaticSiteUsages(site: IReferenceFieldSite, hid: string): Promise<number> {
        // The filter must be BUILT from the entity's filter schema — a
        // hand-written object carries no `values`, and the adapter refuses it
        // (it used to silently query unfiltered). Building also lets the
        // adapter convert the hid to the stored ObjectId shape for
        // reference/asset paths.
        const filter = FilterService.getInstance()
            .getFilterSchema(ContentService.getInstance().getContentSchemaByName(site.bundle, site.entity))
            .build({ fields: { [site.path]: { $eq: hid }, deleted: { $ne: true } } });
        // `length` is the TOTAL match count independent of `limit` (the list
        // stack counts separately), so a minimal page carries the full number.
        const result = await ContentService.getInstance().get(site.bundle, site.entity, { filter, limit: 1 });
        return result.length;
    }

    /**
     * Matches of a dynamic (`dynamicDocumentValues`) site. Mongo cannot
     * express "any value inside this object equals X" through the filter
     * stack when the keys are unknown at query time (the runtime schema names
     * them), so candidates are narrowed by the queryable half — the path
     * holds something, the record is live — and matched in JS, in bounded
     * batches. `$exists` is only part of the filter schema for optional
     * fields; on a required field the built filter degrades to "all live
     * records", which stays a correct superset.
     */
    private async _countDynamicSiteUsages(site: IReferenceFieldSite, hid: string): Promise<number> {
        const filter = FilterService.getInstance()
            .getFilterSchema(ContentService.getInstance().getContentSchemaByName(site.bundle, site.entity))
            .build({ fields: { [site.path]: { $exists: true }, deleted: { $ne: true } } });

        let count = 0;
        let skip = 0;
        for (;;) {
            const page = await ContentService.getInstance().get(site.bundle, site.entity, {
                filter,
                limit: DYNAMIC_SCAN_LIMIT,
                skip,
            });
            for (const content of page.data) {
                // The `values` getter deep-clones on every access — read once.
                if (dynamicSiteMatches(content.values, site, hid)) {
                    count++;
                }
            }
            if (page.data.length < DYNAMIC_SCAN_LIMIT) { break; }
            skip += page.data.length;
        }
        return count;
    }

    private _collectFromSchema(
        schema: Schema,
        parents: string[],
        targetType: string,
        includeDynamic: boolean,
        add: (path: string, field: Field, dynamic?: boolean) => void,
    ): void {
        for (const [name, field] of Object.entries(schema.fields)) {
            this._collectFromField(name, field, parents, targetType, includeDynamic, add);
        }
    }

    private _collectFromField(
        name: string,
        field: Field,
        parents: string[],
        targetType: string,
        includeDynamic: boolean,
        add: (path: string, field: Field, dynamic?: boolean) => void,
    ): void {
        const path = [...parents, name].join(".");
        const fieldType = this._fieldTypeOf(field);

        if (this._canTarget(field, targetType)) {
            add(path, field);
            return;
        }

        // Runtime-schema values: a potential site for any target (see
        // collectReferenceSites), matched by value instead of by path query.
        if (fieldType === "dynamicDocumentValues") {
            if (includeDynamic) { add(path, field, true); }
            return;
        }

        if (fieldType === "multiple") {
            // The items schema holds the resolved item field under `items`.
            const items = this._subSchemaOf(field)?.fields.items;
            if (!items) { return; }
            const itemsType = this._fieldTypeOf(items);
            // Array level is transparent for mongo dot paths — keep the path.
            if (this._canTarget(items, targetType)) {
                // Array of references — report the multiple field itself.
                add(path, field);
            } else if (itemsType === "dynamicDocumentValues") {
                if (includeDynamic) { add(path, field, true); }
            } else if (itemsType === "document" || itemsType === "block") {
                const subSchema = this._subSchemaOf(items);
                if (subSchema) { this._collectFromSchema(subSchema, [...parents, name], targetType, includeDynamic, add); }
            }
            return;
        }

        if (fieldType === "document" || fieldType === "block") {
            const subSchema = this._subSchemaOf(field);
            if (subSchema) { this._collectFromSchema(subSchema, [...parents, name], targetType, includeDynamic, add); }
        }
    }

    private _fieldTypeOf(field: Field): string {
        return String((field.values as IFieldValuesLike).fieldType ?? "");
    }

    /** The RESOLVED sub-schema of a document/block/multiple field instance. */
    private _subSchemaOf(field: Field): Schema | undefined {
        const candidate = field as Field & Partial<IFieldWithSubFields>;
        return typeof candidate.getSubSchema === "function" ? candidate.getSubSchema() : undefined;
    }

    /**
     * Whether a field instance can point at a record of `targetType`. A referenceMultiple naming no
     * type accepts any content entity, so it is a site for every content type.
     */
    private _canTarget(field: Field, targetType: string): boolean {
        const values = field.values as IFieldValuesLike;
        switch (values.fieldType) {
            case "asset":
                return targetType === ASSET_TARGET;
            case "reference":
                return values.reference?.type === targetType;
            case "referenceMultiple":
                return referenceMultipleAccepts(values.references, targetType);
            default:
                return false;
        }
    }
}

export default UsageService;
