import { ISchema, IValues } from "./types";

// CONTEXT
export interface IContextData {
    [key: string]: {
        values: IValues;
        schema: ISchema;
    };
};