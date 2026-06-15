import type EventLog from "../eventLogs/EventLog.js";
import type { ISchemaSearchConfig } from "herp-types";
import type { SearchEngine } from "./SearchEngine.js";
import EventLogService from "../eventLogs/EventLogService.js";
import EntityService from "../entities/EntityService.js";
import ContentService from "../content/ContentService.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import { consoleError, consoleLog } from "../utils/helper.js";
import { getSearchEngine } from "./SearchEngineFactory.js";
import { eventToContentChange } from "../versions/eventToContentChange.js";
import { buildIndexSchema, buildSearchDocument, indexNameFor, parseContentHid, searchTypeFor } from "./searchDocument.js";

interface ContentChange {
    action: string;
    hid: string;
}

const MAX_RETRIES = 3;

/**
 * Keeps the search index in sync with content. Subscribes to the existing
 * `content:create/update/delete` events on {@link EventLogService}, reloads the
 * changed entity through the (permission-agnostic) Service path, builds the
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
        const entityDef = EntityService.getInstance().getEntityByName(bundle, entity);
        // Cast: the api-local IEntity collapses inherited keys to `unknown` via
        // OverrideKeys over IValues' index signature; the shape is ISchemaSearchConfig.
        const search = entityDef?.values.search as ISchemaSearchConfig | undefined;
        if (!search?.enabled) {
            return;
        }

        const indexName = indexNameFor(bundle, entity);

        if (change.action === "delete") {
            await this._engine.delete(indexName, [change.hid]);
            return;
        }

        await this._ensureIndex(indexName, search);
        const content = await ContentService.getInstance().getByHerpId(new HerpId(change.hid));
        const doc = await buildSearchDocument(content, search, searchTypeFor(bundle, entity));
        await this._engine.upsert(indexName, [doc]);
    }

    private async _ensureIndex(indexName: string, search: ISchemaSearchConfig): Promise<void> {
        if (this._definedIndexes.has(indexName)) {
            return;
        }
        await this._engine.defineIndex(indexName, buildIndexSchema(search));
        this._definedIndexes.add(indexName);
    }

    /** Test/maintenance helper: wait until the queue is fully processed. */
    public async flush(): Promise<void> {
        await this._drain();
    }
}
