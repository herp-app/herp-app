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
 * herp record (e.g. price-tier rows → the parent product's `fixedPrices`).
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
        };
        [key: string]: {
            all?: string;
            id?: string;
            count?: string;
            byGroup?: string;
            byKey?: string;
        };
    };
    keys: {
        herp: string;
        column: string;
        /** Aggregation only: parent field (path) replaced by the aggregated array. */
        herpField?: string;
    };
    defaultData?: { [key: string]: unknown };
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
