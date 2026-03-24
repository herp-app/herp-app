import type { Fields } from "herp-types";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";

type MappedFields = {
    [P in Fields["fieldType"]]: Extract<Fields, {fieldType: P}>;
}

type KeysExtending<O, T> = {
    [K in keyof O]: O[K] extends T ? K : never;
}[keyof O];

export type FieldTypes = KeysExtending<MappedFields, {fieldType: unknown}>;

function getFieldDataEmpty<T extends FieldTypes>(fieldType: T, bundle: string): MappedFields[T];
function getFieldDataEmpty(fieldType: FieldTypes, bundle: string): undefined;
function getFieldDataEmpty(fieldType: keyof MappedFields, bundle: string) {
    switch (fieldType) {
        case "multiple":
            return {
                _hid: generateTemporaryHid("Field_multiple"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field",
                name: "newField",
                type:  "field",
                optional: false,
                items: {
                    _hid: "multipleString",
                    fieldType: "string",
                    bundle: bundle,
                    label: "New Field",
                    name: "newField",
                    type:  "field",
                    optional: false,
                },
            };
        case "document":
        case "block":
            return {
                _hid: generateTemporaryHid("Field_" + fieldType),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Document",
                name: "newField",
                type:  "field",
                optional: false,
                fields: {},
            };
        case "enumeration":
            return{
                _hid:  generateTemporaryHid("Field_enumeration"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Enumeration",
                name: "newField",
                type:  "field",
                optional: false,
                items: {},
            };
        case "reference":
            return {
                _hid:  generateTemporaryHid("Field_reference"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Reference",
                name: "newField",
                type:  "field",
                optional: false,
                reference: {
                    type: "",
                }
            };
        case "keyValue":
            return {
                _hid:  generateTemporaryHid("Field_reference"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Reference",
                name: "newField",
                type:  "field",
                optional: false,
                items: {},
            };
        case "string":
        case "date":
        case "number":
        case "boolean":
        case "serial":
        case "password":
            return {
                _hid:  generateTemporaryHid("Field_" + fieldType),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field",
                name: "newField",
                type:  "field",
                optional: false,
            }
    }
}

export default getFieldDataEmpty;