import type { ISchemaSearchConfig } from "herp-types";
import type { SearchEngine } from "./SearchEngine.js";
import EntityService from "../entities/EntityService.js";
import BundleService from "../bundles/BundleService.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { consoleLog } from "../utils/helper.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { buildIndexSchema, buildSearchDocument, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";

const BATCH = 500;

export interface ReindexTypeResult {
    type: string;
    count: number;
}

/**
 * Rebuilds the search index from the source of truth via the (permission-agnostic)
 * Service path. Used for cold start, schema changes and drift repair. Runs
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

    /** Reindex every search-enabled content entity. */
    public async reindexAll(): Promise<ReindexTypeResult[]> {
        const results: ReindexTypeResult[] = [];
        for (const entity of EntityService.getInstance().getEntities().data) {
            const search = entity.values.search as ISchemaSearchConfig | undefined;
            if (!search?.enabled) {
                continue;
            }
            const bundle = this._bundleName(String(entity.bundle));
            if (!bundle) {
                continue;
            }
            const count = await this.reindexType(bundle, entity.name);
            results.push({ type: searchTypeFor(bundle, entity.name), count });
        }
        return results;
    }

    /** Reindex one content type (all its documents). */
    public async reindexType(bundle: string, entity: string): Promise<number> {
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        const search = entityDef?.values.search as ISchemaSearchConfig | undefined;
        if (!search?.enabled) {
            return 0;
        }

        const indexName = indexNameFor(bundle, entity);
        await this._engine.defineIndex(indexName, buildIndexSchema(search));

        let skip = 0;
        let count = 0;
        for (;;) {
            const page = await ContentService.getInstance().get(bundle, entity, { limit: BATCH, skip });
            if (page.data.length === 0) {
                break;
            }
            const docs = await Promise.all(
                page.data.map((content) => buildSearchDocument(content, search, searchTypeFor(bundle, entity))),
            );
            await this._engine.upsert(indexName, docs);
            count += docs.length;
            skip += page.data.length;
            consoleLog(`Search: reindexed ${count} ${searchTypeFor(bundle, entity)}`);
            if (page.data.length < BATCH) {
                break;
            }
        }
        return count;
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
        await this._engine.defineIndex(indexName, buildIndexSchema(search));
        const content = await ContentService.getInstance().getByHerpId(new HerpId(hid));
        const doc = await buildSearchDocument(content, search, searchTypeFor(bundle, entity));
        await this._engine.upsert(indexName, [doc]);
    }

    private _bundleName(bundleId: string): string | undefined {
        try {
            return bundleId.startsWith("Bundle.")
                ? BundleService.getInstance().getBundleById(bundleId)?.name
                : bundleId;
        } catch {
            return undefined;
        }
    }
}
