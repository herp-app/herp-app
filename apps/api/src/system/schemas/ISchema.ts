
import { ISchema as ISchemaBase } from "herp-types";
import { IFields } from "../fields/fields";
import Schema from "./Schema";
import SchemaCache from "./SchemaCache";
import { OverrideKeys } from "../utils/TypescriptHelpers";
import { IField } from "../fields/Field";

export enum ValidationMode {
    update = "UPDATE",
    create = "CREATE",
    read = "READ",
    saveRead = "SAVE_READ",
    saveLoad = "SAVE_LOAD", // Validated content loaded directly from a save place like the database
}

export interface ISchemaValidationOptions {
    validationMode?: ValidationMode;
    schemaCache?: SchemaCache;
    keepEmptyValues?: boolean;
}

export interface IValidationOptions extends ISchemaValidationOptions {
    validationMode: ValidationMode;
    schemaCache?: SchemaCache;
}

export interface ISchema extends OverrideKeys<ISchemaBase, {
    [key: string]: IField;
}> {}


export type FieldPosition = string;
export type FieldPath = Array<FieldPosition>;

export interface IFieldWithSubFields {
    getSubSchema: () => Schema;
}