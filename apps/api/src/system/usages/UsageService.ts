import type Filter from "../filters/Filter.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import EntityService from "../entities/EntityService.js";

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
}

/** Assets are referenced by the dedicated `asset` field type. */
const ASSET_TARGET = "Content__system__assets";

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
 * fields, so querying exactly these (collection, path) sites is exhaustive.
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

    /** All sites whose reference target includes `targetType`
     *  (e.g. "Content__system__assets", "Content__his__calculations"). */
    public collectReferenceSites(targetType: string): IReferenceFieldSite[] {
        const sites: IReferenceFieldSite[] = [];
        for (const entity of EntityService.getInstance().getEntities().data) {
            const values = entity.values as { bundle?: unknown; name?: string; label?: string };
            const bundleHid = String(values.bundle ?? "");
            const bundle = BundleService.getInstance().getBundleById(bundleHid);
            if (!bundle || !values.name) continue;
            try {
                const schema = ContentService.getInstance().getContentSchemaByName(bundle.name, values.name);
                this._collectFromSchema(schema.getDefinition() as Record<string, unknown>, [], targetType, (path, field) => {
                    sites.push({
                        bundle: bundle.name,
                        entity: values.name as string,
                        entityLabel: String(values.label ?? values.name),
                        path,
                        fieldLabel: String(field.label ?? path),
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
     */
    public async countUsages(hid: string): Promise<number> {
        const targetType = String(hid).split(".")[0] ?? "";
        if (!targetType.startsWith("Content__")) return 0;

        let total = 0;
        for (const site of this.collectReferenceSites(targetType)) {
            try {
                const result = await ContentService.getInstance().get(site.bundle, site.entity, {
                    filter: { _hid: "", fields: { [site.path]: { $eq: hid }, deleted: { $ne: true } } } as unknown as Filter,
                    limit: 1,
                });
                total += result.length;
            } catch {
                // A built site that can't be queried holds no counted refs.
            }
        }
        return total;
    }

    private _collectFromSchema(
        schema: Record<string, unknown>,
        parents: string[],
        targetType: string,
        add: (path: string, field: IFieldDefinitionLike) => void,
    ): void {
        for (const [name, definition] of Object.entries(schema)) {
            if (!definition || typeof definition !== "object") continue;
            const field = definition as IFieldDefinitionLike;
            this._collectFromField(name, field, parents, targetType, add);
        }
    }

    private _collectFromField(
        name: string,
        field: IFieldDefinitionLike,
        parents: string[],
        targetType: string,
        add: (path: string, field: IFieldDefinitionLike) => void,
    ): void {
        const path = [...parents, name].join(".");

        if (this._targetsOf(field).includes(targetType)) {
            add(path, field);
            return;
        }

        if (field.fieldType === "multiple" && field.items && typeof field.items === "object") {
            // Array level is transparent for mongo dot paths — keep the path.
            const items = field.items;
            if (this._targetsOf(items).includes(targetType)) {
                // Array of references — report the multiple field itself.
                add(path, field);
            } else if ((items.fieldType === "document" || items.fieldType === "block") && items.fields) {
                this._collectFromSchema(items.fields, [...parents, name], targetType, add);
            }
            return;
        }

        if ((field.fieldType === "document" || field.fieldType === "block") && field.fields) {
            this._collectFromSchema(field.fields, [...parents, name], targetType, add);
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
