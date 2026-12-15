/**
 * @file The types of the integrator configuration: sync tables, mappings, transformers and aggregation.
 */

export type SyncDirection = "toHerp" | "toTable";

export interface ITransformer {
    type: string;
    direction: SyncDirection | "both";
}

export interface ITransformerAddStrings extends ITransformer {
    type: "addStrings";
    prefix?: string;
    suffix?: string;
    mode?: "append" | "prepend";
}

export interface ITransformerCustomFunction extends ITransformer {
    type: "customFunction";
    toHerp?: {
        fallBackValue?: unknown;
        valueFnc?: string;
    };
    toTable?: {
        fallBackValue?: unknown;
        valueFnc?: string;
    };
}

export interface ITransformerToDataType extends ITransformer {
    type: "toDataType";
    dataType: "number" | "string" | "date" | "boolean";
}

export interface ITransformerResolve extends ITransformer {
    type: "resolve";
    /** false silences the resolveFallback report rows for this transform —
     *  for lookups where falling back is routine (e.g. former employees'
     *  usernames), not a data problem worth surfacing per run. Default true. */
    reportFallback?: boolean;
    toHerp?: {
        entity: string;
        fieldName: string;
        fallBackValue?: unknown;
        valueFnc?: string;
    };
    toTable?: {
        lookupQuery: string;
        columnName: string;
        herpField: string;
        fallBackValue?: unknown;
        valueFnc?: string;
    };
}

export interface ITransformerResolveMultiple extends ITransformer {
    type: "resolveMultiple";
    /** See ITransformerResolve.reportFallback. */
    reportFallback?: boolean;
    toHerp?: {
        entity: string;
        fieldName: string;
        query: string;
        columnName: string;
        valueFnc?: string;
    };
    toTable?: {
        /** Lookup executed once per array element; `%value%` is bound to the element. */
        lookupQuery: string;
        /** Column of the lookup result that carries the resolved value. */
        columnName: string;
        /** herp field read when an element is a `Content__` hid that must be dereferenced first. */
        herpField: string;
        /**
         * Separator the resolved values are joined with. The result is ALWAYS
         * one string (the target is a scalar SQL bind / CSV cell, never a JS
         * array); this only overrides the default "," separator.
         */
        join?: string;
        fallBackValue?: unknown;
        valueFnc?: string;
    };
}

export interface ITransformerRtfToText extends ITransformer {
    /**
     * Converts an RTF document string (as legacy Windows applications store
     * rich text in database BLOBs, e.g. `{\rtf1\ansi...}`) into plain text:
     * `\par`/`\line` become newlines, `\'hh` (cp1252) and `\uN` escapes are
     * decoded, header/destination groups (fonttbl, colortbl, ...) are dropped.
     * Non-RTF strings pass through unchanged (trimmed of trailing NULs).
     */
    type: "rtfToText";
}

export interface ITransformerMeasure extends ITransformer {
    type: "measure";
    /** Fixed herp unit key applied to every row (e.g. "piece"). Mutually exclusive with unitMap. */
    unit?: string;
    /** Source column carrying the external unit key; mapped through unitMap (toHerp). */
    unitColumn?: string;
    /** External unit key → herp unit key (e.g. Stk → piece). Mutually exclusive with unit. */
    unitMap?: Record<string, string>;
    toHerp?: {
        /** Herp unit used when the external key has no unitMap entry. Without it the value is dropped (mandatory semantics apply). */
        fallBackUnit?: string;
    };
    toTable?: {
        /** Extra column that receives the external unit key (reverse unitMap lookup). */
        unitColumn?: string;
        /** External value written when the herp unit has no unitMap entry. */
        fallBackUnit?: unknown;
    };
}

export type Transformers =
    | ITransformerAddStrings
    | ITransformerCustomFunction
    | ITransformerMeasure
    | ITransformerResolve
    | ITransformerResolveMultiple
    | ITransformerRtfToText
    | ITransformerToDataType;

export interface IMappingEntry {
    herp: string;
    column: string;
    fallbackColumns?: string[];
    mandatory?: boolean;
    sqlCommand?: string;
    transform?: Array<Transformers>;
}

/**
 * Child-table aggregation: source rows GROUP into an array field on a parent
 * herp record (e.g. price-tier rows → the parent product's `priceTable.tiers`).
 * Combined with `keys` matching the PARENT: `keys.column` is the groupBy
 * column, `keys.herp` the parent lookup field and `keys.herpField` the parent
 * array field the aggregated items replace.
 */
export interface ISyncTableAggregate {
    /** Column whose value groups child rows into one parent (must equal keys.column). */
    groupBy: string;
    /** Optional column the group's rows are sorted by (ascending) before mapping. */
    sort?: string;
    /**
     * Optional `valueFnc` applied to the raw group key before the parent
     * lookup (source keys rarely match herp values verbatim — Firebird CHAR
     * columns pad with spaces, numeric keys arrive as numbers). Without it the
     * key is coerced with `String(key).trim()`.
     */
    keyFnc?: string;
    /**
     * Concat mode: when set, the mapped items are reduced to strings (see
     * {@link itemField}) and joined with this separator — `keys.herpField`
     * then receives ONE string instead of an array. For 1:n child texts that
     * land in a single parent text field.
     */
    join?: string;
    /** Concat mode: the mapped item key whose value becomes the joined element. Required with `join`. */
    itemField?: string;
    /**
     * Fixed values written to the parent together with the aggregation, as
     * field path → value (e.g. `priceTable.origin: imported` next to
     * `keys.herpField: priceTable.tiers`). The rest of the parent stays as it is.
     */
    parentValues?: Record<string, unknown>;
    /**
     * Name of the row table this aggregation follows. After a single row of that table synced
     * (its change event, a dead letter replay), the group whose key is that row's `keys.column`
     * value is collected again, right after the parent and in syncOrder with the other followers.
     * For children that change in the source before their parent becomes visible to the parent's
     * `id` query (the parent's query only takes records that are released later): the parent's
     * change is then the only signal they get, and the order means none of them misses its parent.
     */
    followParent?: string;
    /** Mapping entries applied to each child row to build one array item. */
    item: Array<IMappingEntry>;
}

export interface ISyncTableToHerp {
    sources: {
        main: {
            all: string;
            count: string;
            id: string;
            /** Aggregation: fetch every row of one group; `%value%` is bound to the group key. Required when `aggregate` is set. */
            byGroup?: string;
            /**
             * Fetch one row by SYNC KEY (`%value%` is bound to the herp-side
             * key value). Needed whenever the sync key is NOT the source PK:
             * the `id` query binds a PK, so locating a row for the herp→table
             * conflict check by key through it can hit an unrelated row.
             * `onConflict: preferSource` refuses to resolve toTable conflicts
             * without it.
             */
            byKey?: string;
            /**
             * `deleteMissing` only: every row still in the source, read in one go (no paging). The
             * records of the rows it lists stay even when `all` does not read them, so `all` can sync
             * a window (orders saved since a date) while only records whose row is really gone are
             * deleted. It needs the columns the `keys.herp` mapping entries read.
             */
            present?: string;
        };
        [key: string]: {
            all?: string;
            id?: string;
            count?: string;
            byGroup?: string;
            byKey?: string;
            present?: string;
        };
    };
    keys: {
        /**
         * Herp field the sync key is stored in (row lookup / parent lookup).
         * Required unless `createOnly` is set — an append-only target has no
         * herp-side key to look existing documents up by.
         */
        herp?: string;
        column: string;
        /** Aggregation only: parent field (path) replaced by the aggregated array. */
        herpField?: string;
    };
    defaultData?: { [key: string]: unknown };
    /**
     * Append-only mode for targets WITHOUT a herp-side sync key field (e.g.
     * comments): the engine never looks up or updates an existing document —
     * every unseen/changed source row CREATES one. Idempotency rests SOLELY on
     * the hash table: unchanged source rows skip; clearing the hash table (or
     * editing a source row) creates additional documents. Incompatible with
     * `aggregate`.
     */
    createOnly?: boolean;
    /**
     * Manual-curation guard: rows (or aggregate groups) whose EXISTING herp
     * record matches this herp filter are never written — hand-maintained
     * records survive full re-derivation runs (cache clear). herp evaluates
     * the filter (e.g. `{ fields: { syncProtected: { $eq: true } } }`); bulk
     * runs prefetch the matching key values once, single-row (CDC) syncs ask
     * per row. Skipped rows get NO hash baseline, so clearing the flag makes
     * them sync again on the next run. Counted as `filterSkips`. Needs
     * `keys.herp`, hence incompatible with `createOnly`.
     */
    skip?: { filter: Record<string, unknown> };
    /**
     * Remove herp records whose source row is gone. After a complete bulk run (every source row read;
     * never in a dry run, a probe, a single-row sync or a run that failed) the engine deletes every
     * active record of the entity that carries the sync key (`keys.herp`) when no row of the run
     * kept that key. Every row read keeps its key, whatever happened to it (written, unchanged,
     * filter-skipped, in conflict, in error), except a row the hooks drop with `skip: true`: its
     * record counts as missing, unless the hook also returns `keep: true`. Records without the key and records matching `skip.filter` are never
     * deleted. A run that read no row, or a row whose key cannot be read, deletes nothing. The key of
     * a row comes from the mapping entries that write `keys.herp`, so one is required. Deletes go
     * through the run's writer (quiet in a run without workflows), are counted as `deletes` and
     * reported per record (kind `deleteMissing`). Row tables only: incompatible with `aggregate`
     * and `createOnly`. The table must be the only source of records with this key in the entity.
     * With `sources.main.present` the rows that query lists keep their records as well, so a window
     * in `all` does not delete the records outside it.
     */
    deleteMissing?: boolean;
    /**
     * The table only updates records another table creates (the status of an order the orders table
     * brings in). A row without its record is skipped: no create, no row error and no hash baseline,
     * so it syncs as soon as the record exists. Counted as `missingSkips` and reported per row (kind
     * `recordMissing`). Needs `keys.herp`, so incompatible with `createOnly`; incompatible with
     * `aggregate` and `deleteMissing`, as the records belong to another table.
     */
    updateOnly?: boolean;
    /**
     * Delays in seconds after which a change event is synced again when its row missed a mandatory
     * field, one entry per try. For a row that links a record another table brings in live at the
     * same moment (an order position and its new order): the first try can come before that record.
     * Other errors are not tried again. Default: no second try.
     */
    retryLive?: number[];
    /**
     * The table writes side data onto records another table owns (price tiers, texts), which is no
     * edit of the record: every update asks herp to leave `updatedBy` and `updatedAt` as they are, so
     * the editor and save time the owning table replayed stay. A value the mapping replays itself
     * still wins. Creates are stamped as always. Needs `Special__content__createdFields` (update).
     */
    keepAuditFields?: boolean;
    /** Row-level mapping; may be omitted when `aggregate` is set. */
    mapping?: Array<IMappingEntry>;
    aggregate?: ISyncTableAggregate;
}

export interface ISyncTableFromHerp {
    destination: {
        update: string;
        exists: string;
        insert: string;
    };
    sources: {
        main: {
            entity: string;
            filter?: string;
        };
        [key: string]: {
            entity: string;
            filter?: string;
        };
    };
    keys: {
        herp: string;
        column: string;
    };
    defaultData?: { [key: string]: unknown };
    mapping: Array<IMappingEntry>;
}

export interface ISyncTable {
    name: string;
    serviceName: string;
    table: string;
    entity: string;
    syncOrder?: number;
    /**
     * `false` keeps the table out of the run entirely (no task, no change feed,
     * not part of syncAll) while its yml stays in place — for a table whose
     * mapping is parked. Default true.
     */
    enabled?: boolean;
    /**
     * Filename of a hooks module inside `configuration/` (e.g.
     * `articleImport.cjs`) supplying per-run/per-row derivation logic —
     * see `adapterTable/tableHooks.ts` for the contract. toHerp row-path only.
     */
    hooks?: string;
    sync: {
        toHerp?: ISyncTableToHerp;
        fromHerp?: ISyncTableFromHerp;
    };
}

export type AdapterKind = "firebird" | "mysql" | "csv" | "inMemory";

export interface IServiceFirebird {
    name: string;
    adapter: "firebird";
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    /**
     * Whether the adapter watches the source for changes (HERPSYNC triggers +
     * polling). Default true. `false` makes the source task-driven only: no
     * triggers are installed, nothing is polled, and a pending change queue in
     * the source is left untouched — for runs that must be deterministic.
     */
    changeFeed?: boolean;
    /** Connections in the pool. Default 5. */
    poolSize?: number;
    /**
     * A query that has not answered within this many milliseconds counts as a
     * lost connection: the pool is rebuilt and the query retried. Default 60000.
     */
    queryTimeoutMs?: number;
}

export interface IServiceCsv {
    name: string;
    adapter: "csv";
    /**
     * Either local file path or http(s) URL.
     * If multiple tables share this source, the table.table value
     * is appended (e.g. `${url}/${table}.csv`) when this is a directory/url.
     */
    location: string;
    /** csv field delimiter, default `,` */
    delimiter?: string;
    /** if true, the first row is treated as the header */
    header?: boolean;
    /** poll interval in ms for remote sources (0 = disabled) */
    pollIntervalMs?: number;
}

export interface IServiceInMemory {
    name: string;
    adapter: "inMemory";
}

export type IService = IServiceFirebird | IServiceCsv | IServiceInMemory;
