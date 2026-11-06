import type EventLog from "../eventLogs/EventLog.js";
import type { ISchemaSearchConfig } from "herp-types";
import type { SearchEngine } from "./SearchEngine.js";
import EventLogService from "../eventLogs/EventLogService.js";
import EntityService from "../entities/EntityService.js";
import ContentService from "../content/ContentService.js";
import FilterService from "../filters/FilterService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { consoleError, consoleLog } from "../utils/helper.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { eventToContentTarget } from "../versions/eventToContentChange.js";
import { buildIndexSchema, buildSearchDocument, dateFieldPaths, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";
import ReferenceGraphService from "./ReferenceGraphService.js";
import ReindexService from "./ReindexService.js";

/**
 * @file The search indexer: follows the content bus and keeps each search-enabled entity's
 * index in step with its records and the records that inline them (within the highest populate
 * level, also through a referrer the cascade met first on a longer path), and defines the
 * indexes eagerly. See the class comment for queueing and retries.
 */

interface ContentChange {
    action: string;
    hid: string;
}

const MAX_RETRIES = 3;

/**
 * Keeps the search index in sync with content. Subscribes to the existing
 * `content:create/update/delete` events on {@link EventLogService}, reloads the
 * changed entity through the (permission-agnostic) App path, builds the
 * index document and upserts/deletes it on the {@link SearchEngine}.
 *
 * Only entities with `search.enabled` are indexed. Work runs off a bounded
 * in-memory queue processed sequentially; transient failures retry with
 * backoff, then drop-and-log.
 *
 * Indexes are created eagerly: right after {@link init} (and again whenever an
 * entity configuration is written) every search-enabled type gets its index
 * defined, so a type that became search-enabled by configuration but has not
 * been written since still has an index — a federated multi-search is
 * all-or-nothing and one missing index used to fail it for every type.
 */
export default class IndexerService {
    private static _instance: IndexerService;

    /** Resolved lazily — {@link ensureIndexFor} may be asked before {@link init}. */
    private get _engine(): SearchEngine {
        return getSearchEngine();
    }
    private readonly _queue: ContentChange[] = [];
    private _processing = false;
    private readonly _definedIndexes = new Set<string>();
    /** The eager index pass currently running, if any (concurrent triggers share it). */
    private _ensuring?: Promise<void>;
    /** An entity changed while a pass was running — run once more when it finishes. */
    private _ensureAgain = false;

    public static getInstance(): IndexerService {
        if (!IndexerService._instance) {
            IndexerService._instance = new IndexerService();
        }
        return IndexerService._instance;
    }

    public init(): void {
        ReferenceGraphService.getInstance().build();
        EventLogService.getInstance().on(["content"], ["create", "update", "delete"], this._handler);
        // Config writes announce themselves after the registries are up to date
        // (MigrationService._emitConfigChanges) — a newly search-enabled entity
        // gets its index without waiting for its first write or a reindex.
        EventLogService.getInstance().on(["entity"], ["create", "update"], this._entityHandler);
        consoleLog("Search: indexer listening for content changes");
        // Not awaited: boot must not wait on a slow or unreachable engine.
        void this.ensureIndexes();
    }

    private readonly _entityHandler = (): void => {
        void this.ensureIndexes();
    };

    /**
     * Define the index of every search-enabled type (`defineIndex` is
     * idempotent; already-known indexes are skipped). Never throws: an
     * unreachable engine skips the pass, a failing type is logged and the
     * others still get their index. Calls while a pass runs share it and
     * queue one more pass, so a config change during boot is not lost.
     */
    public async ensureIndexes(): Promise<void> {
        if (this._ensuring) {
            this._ensureAgain = true;
            return this._ensuring;
        }
        this._ensuring = this._ensureIndexesOnce().finally(() => {
            this._ensuring = undefined;
            if (this._ensureAgain) {
                this._ensureAgain = false;
                void this.ensureIndexes();
            }
        });
        return this._ensuring;
    }

    private async _ensureIndexesOnce(): Promise<void> {
        const reachable = await this._engine.health().catch(() => false);
        if (!reachable) {
            consoleError("Search: engine not reachable — indexes are created on the next content write, config change or reindex");
            return;
        }
        let defined = 0;
        for (const { type, bundle, entity } of ReindexService.getInstance().searchEnabledTypes()) {
            const search = this._searchConfig(bundle, entity);
            if (!search?.enabled) {
                continue;
            }
            try {
                await this._ensureIndex(indexNameFor(bundle, entity), search);
                defined++;
            } catch (error) {
                consoleError(`Search: could not define the index for ${type}`, error);
            }
        }
        consoleLog(`Search: ${defined} index${defined === 1 ? "" : "es"} ready`);
    }

    /**
     * Whether an index is known to exist — defined by this process, on boot,
     * on a config change or on the type's first indexed write. A search-enabled
     * type whose index is not known is left out of a federated query.
     */
    public isIndexDefined(indexName: string): boolean {
        return this._definedIndexes.has(indexName);
    }

    /**
     * Make sure a type's index exists before it is searched: free once known,
     * otherwise one idempotent `defineIndex` (so an index the boot pass could
     * not create — engine down at the time — is created on the first search
     * after the engine is back). `false` when the type is not search-enabled or
     * the engine refused; the caller then skips the type.
     */
    public async ensureIndexFor(bundle: string, entity: string): Promise<boolean> {
        const indexName = indexNameFor(bundle, entity);
        if (this._definedIndexes.has(indexName)) {
            return true;
        }
        const search = this._searchConfig(bundle, entity);
        if (!search?.enabled) {
            return false;
        }
        try {
            await this._ensureIndex(indexName, search);
            return true;
        } catch (error) {
            consoleError(`Search: could not define the index for ${searchTypeFor(bundle, entity)}`, error);
            return false;
        }
    }

    // Every write reaches the index, one that asked for no version too: `skipVersion` only keeps
    // it out of the record's history (see IContentEvent.skipVersion).
    private readonly _handler = (event: EventLog): void => {
        const target = eventToContentTarget(event);
        if (!target) {
            return;
        }
        this._enqueue({ action: target.action, hid: target.parentHid });
    };

    private _enqueue(change: ContentChange): void {
        this._queue.push(change);
        void this._drain();
    }

    private async _drain(): Promise<void> {
        if (this._processing) {
            return;
        }
        this._processing = true;
        try {
            while (this._queue.length > 0) {
                const change = this._queue.shift()!;
                await this._processWithRetry(change);
            }
        } finally {
            this._processing = false;
        }
    }

    private async _processWithRetry(change: ContentChange): Promise<void> {
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            try {
                await this._process(change);
                return;
            } catch (error) {
                if (attempt === MAX_RETRIES) {
                    consoleError(`Search: indexing failed for ${change.hid} after ${MAX_RETRIES} attempts`, error);
                    return;
                }
                await new Promise((resolve) => setTimeout(resolve, 100 * attempt));
            }
        }
    }

    private async _process(change: ContentChange): Promise<void> {
        const parsed = parseContentHid(change.hid);
        if (!parsed) {
            return;
        }
        const { bundle, entity } = parsed;

        // 1. Index the changed document itself, if its own type is search-enabled.
        const search = this._searchConfig(bundle, entity);
        if (search?.enabled) {
            if (change.action === "delete") {
                await this._engine.delete(indexNameFor(bundle, entity), [change.hid]);
            } else {
                await this._reindexOne(change.hid, bundle, entity, search);
            }
        }

        // 2. Refresh documents that inline this one. Runs even when the changed
        // type is not itself indexed — enabled entities may still embed it. The
        // changed record itself counts as reached before any referrer (-1).
        await this._invalidateReferrers(bundle, entity, change.hid, new Map([[change.hid, -1]]), 0);
    }

    /** Build and upsert the index document for a single content hid. */
    private async _reindexOne(hid: string, bundle: string, entity: string, search: ISchemaSearchConfig): Promise<void> {
        await this._ensureIndex(indexNameFor(bundle, entity), search);
        const content = await ContentService.getInstance().getByHerpId(new HerpId(hid));
        const doc = await buildSearchDocument(content, search, searchTypeFor(bundle, entity));
        await this._engine.upsert(indexNameFor(bundle, entity), [doc]);
    }

    /**
     * Re-index every search-enabled document that inlines the changed content,
     * cascading up to the configured max populate level (cycle-guarded).
     *
     * `reached` holds the depth each record was reached at, the closest to the
     * change. A record is re-indexed once. Reached again closer to the change,
     * it is walked again, now with more levels left: met first on a longer
     * path, its own referrers were cut off by the level bound, although their
     * documents inline the change through it. Reached again as far or farther,
     * it is skipped, which also ends a cycle.
     */
    private async _invalidateReferrers(
        bundle: string,
        entity: string,
        hid: string,
        reached: Map<string, number>,
        depth: number,
    ): Promise<void> {
        if (depth >= ReferenceGraphService.getInstance().maxPopulateLevel()) {
            return;
        }
        for (const referrer of ReferenceGraphService.getInstance().referrersOf(bundle, entity)) {
            const search = this._searchConfig(referrer.bundle, referrer.entity);
            if (!search?.enabled) {
                continue;
            }
            // Built from the entity's filter schema — a hand-written object
            // carries no `values` and the adapter refuses it (it used to
            // silently query UNFILTERED here, reindexing every record of the
            // referrer type instead of the actual referrers).
            const filter = FilterService.getInstance()
                .getFilterSchema(ContentService.getInstance().getContentSchemaByName(referrer.bundle, referrer.entity))
                .build({ fields: { [referrer.fieldPath]: { $eq: hid } } });
            let skip = 0;
            for (;;) {
                const page = await ContentService.getInstance().get(referrer.bundle, referrer.entity, {
                    filter,
                    limit: 500,
                    skip,
                });
                for (const content of page.data) {
                    const referrerHid = String(content.values._hid);
                    const before = reached.get(referrerHid);
                    if (before !== undefined && before <= depth) {
                        continue;
                    }
                    reached.set(referrerHid, depth);
                    if (before === undefined) {
                        await this._reindexOne(referrerHid, referrer.bundle, referrer.entity, search);
                    }
                    await this._invalidateReferrers(referrer.bundle, referrer.entity, referrerHid, reached, depth + 1);
                }
                if (page.data.length < 500) {
                    break;
                }
                skip += page.data.length;
            }
        }
    }

    private _searchConfig(bundle: string, entity: string): ISchemaSearchConfig | undefined {
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        // Cast: the api-local IEntity collapses inherited keys to `unknown` via
        // OverrideKeys over IValues' index signature; the shape is ISchemaSearchConfig.
        return entityDef?.values.search as ISchemaSearchConfig | undefined;
    }

    private async _ensureIndex(indexName: string, search: ISchemaSearchConfig): Promise<void> {
        if (this._definedIndexes.has(indexName)) {
            return;
        }
        await this._engine.defineIndex(indexName, buildIndexSchema(search, this._datePathsFor(indexName)));
        this._definedIndexes.add(indexName);
    }

    /** Date-typed paths of the index's entity (index name: content__<bundle>__<entity>). */
    private _datePathsFor(indexName: string): Array<string> {
        const [, bundle, entity] = indexName.split("__");
        try {
            return dateFieldPaths(ContentService.getInstance().getContentSchemaByName(bundle, entity));
        } catch {
            return [];
        }
    }

    /** Test/maintenance helper: wait until the queue is fully processed. */
    public async flush(): Promise<void> {
        await this._drain();
    }
}
