
export interface IValues {
    [keys: string]: unknown;
}


export interface ISchema {
    [keys: string]: unknown;
}


export type FieldPosition = string;
export type FieldPath = Array<FieldPosition>;


export * from './namespaceEvents';