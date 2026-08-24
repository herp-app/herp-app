import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";
import FilterService from "../filters/FilterService.js";
import { consoleError } from "../utils/helper.js";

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

/** Page size for the dynamic-site candidate scan in {@link UsageService.countUsages}. */
const DYNAMIC_SCAN_LIMIT = 200;

interface IFieldDefinitionLike {
    fieldType?: string;
    label?: string;
    reference?: { type?: string };
    references?: Array<{ type?: string }>;
    items?: IFieldDefinitionLike;
    fields?: Record<string, unknown>;
}

/**
 * Generic "used in" lookup support: for a target content type, every field
 * path across the entity schemas that can hold a reference to it —
 * `reference`, `referenceMultiple`, `asset`, wrapped in `multiple` and/or
 * nested in `document`/`block` fields. References only ever live in these
 * fields, so querying exactly these (collection, path) sites is exhaustive
 * for STATICALLY typed schemas.
 *
 * `dynamicDocumentValues` fields are the exception: they store a flat object
 * of values whose schema is resolved at runtime from a referenced record, and
 * reference/asset values inside it are plain hid strings. Those paths are
 * reported as `dynamic` sites (opt-in via `includeDynamic`) for every target,
 * and matching them means walking the stored value, not querying the path.
 *
 * Walked on demand from the in-memory schemas, so the result is always
 * current with the designer; the caller (UsageResolver) runs the actual
 * queries through the Provider layer so permissions apply per site.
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
            if (!bundle || !values.name) continue;
            try {
                const schema = ContentService.getInstance().getContentSchemaByName(bundle.name, values.name);
                this._collectFromSchema(schema.getDefinition() as Record<string, unknown>, [], targetType, options?.includeDynamic === true, (path, field, dynamic) => {
                    sites.push({
                        bundle: bundle.name,
                        entity: values.name as string,
                        entityLabel: String(values.label ?? values.name),
                        path,
                        fieldLabel: String(field.label ?? path),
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
        const targetType = String(hid).split(".")[0] ?? "";
        if (!targetType.startsWith("Content__")) return 0;

        let total = 0;
        for (const site of this.collectReferenceSites(targetType, { includeDynamic: true })) {
            try {
                total += site.dynamic
                    ? await this._countDynamicSiteUsages(site, hid)
                    : await this._countStaticSiteUsages(site, hid);
            } catch (error) {
                // A site that cannot be queried contributes no count — but
                // never silently: this total guards deletes.
                consoleError(`UsageService: counting usages of "${hid}" at ${site.bundle}/${site.entity} "${site.path}" failed`, error);
            }
        }
        return total;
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
                const values = content.values as Record<string, unknown>;
                if (this._valuesAtPath(values, site.path.split(".")).some(value => this._containsHid(value, hid))) {
                    count++;
                }
            }
            if (page.data.length < DYNAMIC_SCAN_LIMIT) break;
            skip += page.data.length;
        }
        return count;
    }

    /** All values stored at a dotted path, array levels transparent (the JS
     *  twin of mongo dot-notation matching inside arrays). */
    private _valuesAtPath(container: unknown, segments: string[]): unknown[] {
        if (segments.length === 0) return [container];
        if (Array.isArray(container)) {
            return container.flatMap(item => this._valuesAtPath(item, segments));
        }
        if (container && typeof container === "object") {
            const next = (container as Record<string, unknown>)[segments[0]];
            return next === undefined ? [] : this._valuesAtPath(next, segments.slice(1));
        }
        return [];
    }

    /**
     * True when a stored dynamic value contains `hid` anywhere. The storage
     * contract is a flat object of runtime-schema values whose reference/
     * asset entries are PLAIN hid strings, with at most one repeatable-group
     * level (arrays of flat documents). The walk stays fully recursive so a
     * deeper shape still matches instead of silently escaping the delete
     * guard.
     */
    private _containsHid(value: unknown, hid: string): boolean {
        if (typeof value === "string") return value === hid;
        if (Array.isArray(value)) return value.some(item => this._containsHid(item, hid));
        if (value && typeof value === "object") return Object.values(value).some(item => this._containsHid(item, hid));
        return false;
    }

    private _collectFromSchema(
        schema: Record<string, unknown>,
        parents: string[],
        targetType: string,
        includeDynamic: boolean,
        add: (path: string, field: IFieldDefinitionLike, dynamic?: boolean) => void,
    ): void {
        for (const [name, definition] of Object.entries(schema)) {
            if (!definition || typeof definition !== "object") continue;
            const field = definition as IFieldDefinitionLike;
            this._collectFromField(name, field, parents, targetType, includeDynamic, add);
        }
    }

    private _collectFromField(
        name: string,
        field: IFieldDefinitionLike,
        parents: string[],
        targetType: string,
        includeDynamic: boolean,
        add: (path: string, field: IFieldDefinitionLike, dynamic?: boolean) => void,
    ): void {
        const path = [...parents, name].join(".");

        if (this._targetsOf(field).includes(targetType)) {
            add(path, field);
            return;
        }

        // Runtime-schema values: a potential site for any target (see
        // collectReferenceSites), matched by value instead of by path query.
        if (field.fieldType === "dynamicDocumentValues") {
            if (includeDynamic) add(path, field, true);
            return;
        }

        if (field.fieldType === "multiple" && field.items && typeof field.items === "object") {
            // Array level is transparent for mongo dot paths — keep the path.
            const items = field.items;
            if (this._targetsOf(items).includes(targetType)) {
                // Array of references — report the multiple field itself.
                add(path, field);
            } else if (items.fieldType === "dynamicDocumentValues") {
                if (includeDynamic) add(path, field, true);
            } else if ((items.fieldType === "document" || items.fieldType === "block") && items.fields) {
                this._collectFromSchema(items.fields, [...parents, name], targetType, includeDynamic, add);
            }
            return;
        }

        if ((field.fieldType === "document" || field.fieldType === "block") && field.fields) {
            this._collectFromSchema(field.fields, [...parents, name], targetType, includeDynamic, add);
        }
    }

    /** The content types a field definition can point at. */
    private _targetsOf(field: IFieldDefinitionLike): string[] {
        switch (field.fieldType) {
            case "asset":
                return [ASSET_TARGET];
            case "reference":
                return field.reference?.type ? [field.reference.type] : [];
            case "referenceMultiple":
                return (field.references ?? []).map((r) => r.type ?? "").filter(Boolean);
            default:
                return [];
        }
    }
}

export default UsageService;
