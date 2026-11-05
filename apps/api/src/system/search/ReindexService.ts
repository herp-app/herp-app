import type { ISchemaSearchConfig } from "herp-types";
import { isHidOfType } from "herp-types";
import type { SearchEngine } from "./SearchEngine.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { consoleLog } from "../utils/helper.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { buildIndexSchema, buildSearchDocument, dateFieldPaths, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";

/**
 * @file Rebuilds the search index from the stored records. It indexes all search enabled types,
 * repairs drift between the index and the records and keeps single records up to date.
 */

const BATCH = 500;

export interface ReindexTypeResult {
    type: string;
    count: number;
}

export interface RepairTypeResult {
    type: string;
    /** Live documents (re)indexed from the source of truth. */
    indexed: number;
    /** Stale index entries removed (present in the index, absent in the source). */
    removed: number;
}

export interface SearchEnabledType {
    /** `bundle__entity` search type key (as used for the index name). */
    type: string;
    bundle: string;
    entity: string;
}

/**
 * Rebuilds the search index from the source of truth via the (permission-agnostic)
 * App path. Used for cold start, schema changes and drift repair. Runs
 * in-process — see `herp-cli reindex`.
 */
export default class ReindexService {
    private static _instance: ReindexService;

    private get _engine(): SearchEngine {
        return getSearchEngine();
    }

    public static getInstance(): ReindexService {
        if (!ReindexService._instance) {
            ReindexService._instance = new ReindexService();
        }
        return ReindexService._instance;
    }

    /**
     * Every search-enabled content type, as `{ type, bundle, entity }`. An entity
     * whose content schema failed to build (it is registered, but unreadable) is
     * left out — it is reported at boot, and one broken type must not abort a
     * whole reindex run for the others.
     */
    public searchEnabledTypes(): SearchEnabledType[] {
        const types: SearchEnabledType[] = [];
        for (const entity of EntityService.getInstance().getEntities().data) {
            const search = entity.values.search as ISchemaSearchConfig | undefined;
            if (!search?.enabled) {
                continue;
            }
            const bundle = this._bundleName(String(entity.bundle));
            if (!bundle) {
                continue;
            }
            if (!this._hasContentSchema(bundle, entity.name)) {
                consoleLog(`Search: skipping ${searchTypeFor(bundle, entity.name)} — the entity has no content schema`);
                continue;
            }
            types.push({ type: searchTypeFor(bundle, entity.name), bundle, entity: entity.name });
        }
        return types;
    }

    /** Reindex every search-enabled content entity. */
    public async reindexAll(): Promise<ReindexTypeResult[]> {
        const results: ReindexTypeResult[] = [];
        for (const { type, bundle, entity } of this.searchEnabledTypes()) {
            const count = await this.reindexType(bundle, entity);
            results.push({ type, count });
        }
        return results;
    }

    private _hasContentSchema(bundle: string, entity: string): boolean {
        try {
            ContentService.getInstance().getContentSchemaByName(bundle, entity);
            return true;
        } catch {
            return false;
        }
    }

    /** Date-typed paths of an entity — for the numeric range companions. */
    private _datePathsFor(bundle: string, entity: string): Array<string> {
        try {
            return dateFieldPaths(ContentService.getInstance().getContentSchemaByName(bundle, entity));
        } catch {
            return [];
        }
    }

    /** Reindex one content type (all its documents). */
    public async reindexType(bundle: string, entity: string): Promise<number> {
        const search = this._searchConfig(bundle, entity);
        if (!search?.enabled) {
            return 0;
        }
        const indexName = indexNameFor(bundle, entity);
        await this._engine.defineIndex(indexName, buildIndexSchema(search, this._datePathsFor(bundle, entity)));
        const live = await this._upsertLive(bundle, entity, search, indexName);
        return live.size;
    }

    /**
     * Reconcile the index for one content type against the source of truth:
     * (re)index every live document, then delete any index entry whose `_hid`
     * no longer exists as live content — the drift the upsert-only reindex path
     * cannot heal (e.g. a delete that never reached the {@link IndexerService}).
     */
    public async repairType(bundle: string, entity: string): Promise<RepairTypeResult> {
        const type = searchTypeFor(bundle, entity);
        const search = this._searchConfig(bundle, entity);
        if (!search?.enabled) {
            return { type, indexed: 0, removed: 0 };
        }
        const indexName = indexNameFor(bundle, entity);
        await this._engine.defineIndex(indexName, buildIndexSchema(search, this._datePathsFor(bundle, entity)));

        const live = await this._upsertLive(bundle, entity, search, indexName);
        const indexed = await this._engine.listIds(indexName);
        const stale = indexed.filter((hid) => !live.has(hid));
        if (stale.length > 0) {
            await this._engine.delete(indexName, stale);
            consoleLog(`Search: repaired ${type} — removed ${stale.length} stale entr${stale.length === 1 ? "y" : "ies"}`);
        }
        return { type, indexed: live.size, removed: stale.length };
    }

    /** Reconcile every search-enabled content type against the source of truth. */
    public async repairAll(): Promise<RepairTypeResult[]> {
        const results: RepairTypeResult[] = [];
        for (const { bundle, entity } of this.searchEnabledTypes()) {
            results.push(await this.repairType(bundle, entity));
        }
        return results;
    }

    /**
     * Upsert every live document of a type into its index (paged), returning the
     * set of live `_hid`s. Shared by {@link reindexType} and {@link repairType}.
     */
    private async _upsertLive(
        bundle: string,
        entity: string,
        search: ISchemaSearchConfig,
        indexName: string,
    ): Promise<Set<string>> {
        const live = new Set<string>();
        let skip = 0;
        for (;;) {
            const page = await ContentService.getInstance().get(bundle, entity, { limit: BATCH, skip });
            if (page.data.length === 0) {
                break;
            }
            const docs = await Promise.all(
                page.data.map((content) => buildSearchDocument(content, search, searchTypeFor(bundle, entity))),
            );
            await this._engine.upsert(indexName, docs);
            for (const doc of docs) {
                live.add(doc._hid);
            }
            skip += page.data.length;
            consoleLog(`Search: reindexed ${live.size} ${searchTypeFor(bundle, entity)}`);
            if (page.data.length < BATCH) {
                break;
            }
        }
        return live;
    }

    private _searchConfig(bundle: string, entity: string): ISchemaSearchConfig | undefined {
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        return entityDef?.values.search as ISchemaSearchConfig | undefined;
    }

    /** Reindex a single content document by hid. */
    public async reindexOne(hid: string): Promise<void> {
        const parsed = parseContentHid(hid);
        if (!parsed) {
            return;
        }
        const { bundle, entity } = parsed;
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        const search = entityDef?.values.search as ISchemaSearchConfig | undefined;
        if (!search?.enabled) {
            return;
        }
        const indexName = indexNameFor(bundle, entity);
        await this._engine.defineIndex(indexName, buildIndexSchema(search, this._datePathsFor(bundle, entity)));
        const content = await ContentService.getInstance().getByHerpId(new HerpId(hid));
        const doc = await buildSearchDocument(content, search, searchTypeFor(bundle, entity));
        await this._engine.upsert(indexName, [doc]);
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
