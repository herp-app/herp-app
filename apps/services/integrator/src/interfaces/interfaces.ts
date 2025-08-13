export type SyncDirection = "toHerp" | "toTable";

export interface ITransformer {
    type: string;
    direction: SyncDirection | "both";
}

export interface ITransformerAddStrings extends ITransformer {
    type: "addStrings",
    prefix?: string;
    suffix?: string;
    mode?: "append" | "prepend";
}

export interface ITransformerCustomFunction extends ITransformer {
    type: "customFunction",
    toHerp: {
        fallBackValue: unknown;
        valueFnc?: string;
    };
    toTable: {
        fallBackValue: unknown;
        valueFnc?: string;
    };
}

export interface ITransformerToDataType extends ITransformer {
    type: "toDataType",
    dataType: "number" | "string" | "date"
}

export interface ITransformerResolve extends ITransformer {
    type: "resolve",
    toHerp: {
        entity: string;
        fieldName: string;
        fallBackValue: unknown;
        valueFnc?: string;
    };
    toTable: {
        lookupQuery: string;
        columnName: string;
        herpField: string;
        fallBackValue: unknown;
        valueFnc?: string;
    }
}

export interface ITransformerResolveMultiple extends ITransformer {
    type: "resolveMultiple",
    toHerp: {
        entity: string;
        fieldName: string;
        query: string;
        columnName: string;
        valueFnc?: string;
    };
    toTable: {
        table: string;
        columnName: string;
        fallBackValue?: unknown;
        valueFnc?: string;
    }
}

export type Transformers =  ITransformerAddStrings
                            | ITransformerCustomFunction
                            | ITransformerResolve 
                            | ITransformerResolveMultiple 
                            | ITransformerToDataType;

export interface ISyncTable {
    name: string;
    serviceName: string;
    table: string;
    entity: string;
    syncOrder?: number;
    sync: {
        toHerp?: {
            sources: {
                main: {
                    all: string;
                    count: string;
                    id: string;
                }
                [key: string]: {
                    all?: string;
                    id?: string;
                }
            }
            keys: {
                herp: string;
                column: string;
            };
            defaultData?: {[key: string]: unknown};
            mapping: Array<{
                herp: string;
                column: string;
                fallbackColumns?: string[];
                mandatory?: boolean;
                transform?: Array<Transformers>;
            }>;
        }
        fromHerp?: {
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
                }
            }
            keys: {
                herp: string;
                column: string;
            };
            defaultData?: {[key: string]: unknown};
            mapping: Array<{
                herp: string;
                column: string;
                sqlCommand?: string;
                fallbackColumns?: string[];
                mandatory?: boolean;
                transform?: Array<Transformers>;
            }>;
        }
    };
}

export interface IService {
    name: string;
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    adapter: "firebird" | "mysql";
}