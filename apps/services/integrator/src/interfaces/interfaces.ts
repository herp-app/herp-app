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
        table: string;
        columnName: string;
        fallBackValue?: unknown;
        valueFnc?: string;
    };
}

export type Transformers =
    | ITransformerAddStrings
    | ITransformerCustomFunction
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

export interface ISyncTableToHerp {
    sources: {
        main: {
            all: string;
            count: string;
            id: string;
        };
        [key: string]: {
            all?: string;
            id?: string;
            count?: string;
        };
    };
    keys: {
        herp: string;
        column: string;
    };
    defaultData?: { [key: string]: unknown };
    mapping: Array<IMappingEntry>;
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
