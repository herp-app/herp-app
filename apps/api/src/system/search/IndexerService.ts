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
import { eventToContentChange } from "../versions/eventToContentChange.js";
import { buildIndexSchema, buildSearchDocument, dateFieldPaths, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";
import ReferenceGraphService from "./ReferenceGraphService.js";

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
 */
export default class IndexerService {
    private static _instance: IndexerService;

    private _engine!: SearchEngine;
    private readonly _queue: ContentChange[] = [];
    private _processing = false;
    private readonly _definedIndexes = new Set<string>();

    public static getInstance(): IndexerService {
        if (!IndexerService._instance) {
            IndexerService._instance = new IndexerService();
        }
        return IndexerService._instance;
    }

    public init(): void {
        this._engine = getSearchEngine();
        ReferenceGraphService.getInstance().build();
        EventLogService.getInstance().on(["content"], ["create", "update", "delete"], this._handler);
        consoleLog("Search: indexer listening for content changes");
    }

    private readonly _handler = (event: EventLog): void => {
        const change = eventToContentChange(event);
        if (!change) {
            return;
        }
        this._enqueue({ action: change.action, hid: change.parentHid });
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
        // type is not itself indexed — enabled entities may still embed it.
        await this._invalidateReferrers(bundle, entity, change.hid, new Set([change.hid]), 0);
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
     */
    private async _invalidateReferrers(
        bundle: string,
        entity: string,
        hid: string,
        visited: Set<string>,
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
                    if (visited.has(referrerHid)) {
                        continue;
                    }
                    visited.add(referrerHid);
                    await this._reindexOne(referrerHid, referrer.bundle, referrer.entity, search);
                    await this._invalidateReferrers(referrer.bundle, referrer.entity, referrerHid, visited, depth + 1);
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
