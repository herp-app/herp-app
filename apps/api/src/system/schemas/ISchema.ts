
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
    saveLoad = "SAVE_LOAD", // Validated content loaded directly into a BaseCollection from a save place like the database. Maybe sometimes user adds fields but some entries don't have this fields BaseCollection still creates including sensitive information
    saveRead = "SAVE_READ", // Same as SAVE_LOAD but fields can strip sensitive information like password field.
}

export interface ISchemaValidationOptions {
    validationMode?: ValidationMode;
    schemaCache?: SchemaCache;
    keepEmptyValues?: boolean;
    strict?: boolean;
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