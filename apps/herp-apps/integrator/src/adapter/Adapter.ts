import type { IService } from "../interfaces/interfaces.js";

export interface AdapterCapabilities {
    /** read from the source (pageAll / getById / queryLookup) */
    read: boolean;
    /** write back into the source (insert / update / exists) */
    write: boolean;
    /** push-based change detection (onChange) */
    changeFeed: boolean;
}

export interface AdapterChangeEvent {
    table: string;
    id: string;
}

/**
 * Source-system abstraction. Everything the sync algorithm needs from an
 * external database (firebird, mysql, csv, ...) is expressed by this
 * interface. The algorithm itself lives in {@link AdapterTable}.
 *
 * Implementations declare what they can do via {@link capabilities}; the
 * sync engine refuses to set up a `fromHerp` mapping against a read-only
 * adapter at boot time instead of failing silently at runtime.
 */
export default abstract class Adapter {
    public readonly name: string;
    public readonly config: IService;

    public abstract readonly capabilities: AdapterCapabilities;

    constructor(config: IService) {
        this.config = config;
        this.name = config.name;
    }

    /** One-time setup (create triggers, sync tables, etc.). Must be idempotent. */
    public async install(): Promise<void> {
        // no-op default
    }

    /** Called once after install, before the first sync. */
    public async init(): Promise<void> {
        // no-op default
    }

    /** Free resources. Called from tests / on shutdown. */
    public async dispose(): Promise<void> {
        // no-op default
    }

    /**
     * What the source is right now, for operators and the nightly: the database file and when
     * it was created (for a restored copy: the time of the restore), plus whatever else the
     * source can tell about itself. Adapters without such a notion answer `{}`.
     */
    public async info(): Promise<Record<string, unknown>> {
        return {};
    }

    /**
     * Total row count of the SQL/source-side query used as `toHerp.sources.main.count`.
     * For CSV-style adapters where `countQuery` is meaningless, the implementation
     * is free to return the dataset row count instead.
     */
    public abstract count(countQuery: string): Promise<number>;

    /**
     * Fetch one page of rows for the bulk sync.
     * `query` may contain `%skip%` / `%limit%` placeholders.
     */
    public abstract pageAll(
        query: string,
        skip: number,
        limit: number,
    ): Promise<Array<Record<string, unknown>>>;

    /** Fetch one row by sync id (query may contain `%id%`). */
    public abstract getById(
        query: string,
        id: string | number,
    ): Promise<Record<string, unknown> | undefined>;

    /**
     * Execute a parameterised "lookup" query as used by the `resolve` transformer.
     * `params` replace `%value%`, `%columnName%`, ... placeholders.
     * Implementations must escape / bind params; never `String.replace` directly.
     */
    public abstract lookup(
        query: string,
        params: Record<string, unknown>,
    ): Promise<Array<Record<string, unknown>>>;

    /** True when a row with the given key exists. */
    public async exists(_existsQuery: string, _id: string | number): Promise<boolean> {
        throw new Error(`Adapter "${this.name}" does not support exists()`);
    }

    /** Insert a row built from a fieldObject. */
    public async insert(
        _insertTemplate: string,
        _fieldObject: Record<string, unknown>,
    ): Promise<void> {
        throw new Error(`Adapter "${this.name}" does not support insert()`);
    }

    /**
     * Update an existing row. `setExpressions` is an array of
     * `column = ?` (or `column = sqlCommand`) fragments built by the engine.
     */
    public async update(
        _updateTemplate: string,
        _setExpressions: string[],
        _params: unknown[],
        _id: string | number,
    ): Promise<void> {
        throw new Error(`Adapter "${this.name}" does not support update()`);
    }

    /**
     * Subscribe to change notifications for the given source table.
     * Returns an unsubscribe handle. Adapters without changeFeed
     * may return a no-op.
     */
    public onChange(_table: string, _cb: (ev: AdapterChangeEvent) => void): () => void {
        return () => {};
    }
}
