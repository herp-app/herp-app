import type { ISchemaSearchConfig } from "herp-types";
import { isHidOfType, parseContentType } from "herp-types";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import { eachFieldDeep } from "../schemas/SchemaUtils.js";
import { consoleLog } from "../utils/helper.js";

/**
 * @file The reference graph of the search index: for each content type, the search-enabled
 * entities (and field paths) that reference it, so a change re-indexes everything embedding it.
 */

/** A field on a (search-enabled) entity that references another content type. */
export interface Referrer {
    bundle: string;
    entity: string;
    /** Dot path of the reference field on the referrer (Mongo-queryable). */
    fieldPath: string;
}

interface ReferenceFieldLike {
    fieldType?: string;
    reference?: { type?: string };
    references?: Array<{ type?: string }>;
}

/** The content types a reference field definition points at (forward references only). */
export function referenceTargets(field: ReferenceFieldLike): string[] {
    switch (field.fieldType) {
        case "reference": {
            const type = field.reference?.type;
            return typeof type === "string" ? [type] : [];
        }
        case "referenceMultiple": {
            const refs = field.references;
            return Array.isArray(refs) ? refs.map((r) => r?.type).filter((t): t is string => typeof t === "string") : [];
        }
        // referenceBackwards is virtual (computed via lookup), not a stored inline value.
        default:
            return [];
    }
}

/** Parse a `Content__<bundle>__<entity>` reference target (the herp-types hid module's parser). */
export { parseContentType };

/**
 * Knows, for each content type, which search-enabled entities reference it (and
 * at which field path). Because the index inlines referenced subdocs, a change
 * to a type must re-index everything that embeds it — this graph answers
 * "who references X?" without maintaining a separate reverse index.
 */
export default class ReferenceGraphService {
    private static _instance: ReferenceGraphService;

    private readonly _edges = new Map<string, Referrer[]>();
    private _maxLevel = 1;

    public static getInstance(): ReferenceGraphService {
        if (!ReferenceGraphService._instance) {
            ReferenceGraphService._instance = new ReferenceGraphService();
        }
        return ReferenceGraphService._instance;
    }

    /** (Re)build the graph from the search-enabled entities' schemas. */
    public build(): void {
        this._edges.clear();
        let maxLevel = 1;

        for (const entity of EntityService.getInstance().getEntities().data) {
            const search = entity.values.search as ISchemaSearchConfig | undefined;
            if (!search?.enabled) {
                continue;
            }
            const bundle = this._bundleName(String(entity.bundle));
            if (!bundle) {
                continue;
            }
            maxLevel = Math.max(maxLevel, search.populateByLevel ?? 1);

            // An entity can be flagged `search.enabled` while its content schema
            // failed to build (ContentService.init swallows the build error and
            // skips it — e.g. an app entity with an unresolvable field).
            // Tolerate that here too: skip the entity with a warning instead of
            // taking the whole boot down.
            let schema;
            try {
                schema = ContentService.getInstance().getContentSchemaByName(bundle, entity.name);
            } catch (e) {
                consoleLog(`Search: skipping reference graph for ${bundle}/${entity.name} — content schema unavailable (entity is search.enabled but its schema failed to build)`, e);
                continue;
            }
            eachFieldDeep(schema, (path, _fieldName, field) => {
                for (const target of referenceTargets(field as unknown as ReferenceFieldLike)) {
                    const parsed = parseContentType(target);
                    if (!parsed) {
                        continue;
                    }
                    const key = `${parsed.bundle}__${parsed.entity}`;
                    const list = this._edges.get(key) ?? [];
                    list.push({ bundle, entity: entity.name, fieldPath: path.join(".") });
                    this._edges.set(key, list);
                }
            });
        }

        this._maxLevel = maxLevel;
        consoleLog(`Search: reference graph built (${this._edges.size} referenced type(s), max populate level ${maxLevel})`);
    }

    /** Search-enabled entities that reference the given content type. */
    public referrersOf(bundle: string, entity: string): Referrer[] {
        return this._edges.get(`${bundle}__${entity}`) ?? [];
    }

    /** Highest populateByLevel across enabled entities — the reverse-cascade bound. */
    public maxPopulateLevel(): number {
        return this._maxLevel;
    }

    private _bundleName(bundleId: string): string | undefined {
        try {
            return isHidOfType(bundleId, "Bundle")
                ? BundleService.getInstance().getBundleById(bundleId)?.name
                : bundleId;
        } catch {
            return undefined;
        }
    }
}
