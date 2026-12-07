import type { Fields, IField } from "herp-types";
import generateTemporaryHid from "../../../utils/generateTemporaryHid";

/**
 * @file The empty definition a new field of each field type starts with in the field designer
 * (`getFieldDataEmpty`). A palette drop, the add-field dialog and the structure editors create
 * it, then the user refines it in FieldEdit. Placeholders stand for what is picked right after,
 * like the entity of a reference or an asset type. A `referenceMultiple` starts with no
 * `references`. This means it links a record of any content entity. A `dateRange` starts optional,
 * without a default value and without unique.
 */

type MappedFields = {
    [P in Fields["fieldType"]]: Extract<Fields, {fieldType: P}>;
}

type KeysExtending<O, T> = {
    [K in keyof O]: O[K] extends T ? K : never;
}[keyof O];

export type FieldTypes = KeysExtending<MappedFields, {fieldType: unknown}>;

function getFieldDataEmpty<T extends FieldTypes>(fieldType: T, bundle: string): MappedFields[T];
function getFieldDataEmpty(fieldType: FieldTypes, bundle: string): undefined;
function getFieldDataEmpty(fieldType: keyof MappedFields, bundle: string): IField | undefined {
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
            return {
                _hid: generateTemporaryHid("Field_document"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Document",
                name: "newFieldDocument",
                type:  "field",
                optional: false,
                fields: {},
            };
        case "block":
            return {
                _hid: generateTemporaryHid("Field_block"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Block",
                name: "newFieldBlock",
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
                name: "newFieldEnumeration",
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
                name: "newFieldReference",
                type:  "field",
                optional: false,
                reference: {
                    type: "",
                }
            };
        case "referenceMultiple":
            return {
                _hid:  generateTemporaryHid("Field_referenceMultiple"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Link",
                name: "newFieldLink",
                type:  "field",
                optional: true,
                // Empty = a record of any content entity; the entities it may
                // link are narrowed in FieldEdit after the drop, if at all.
                references: [],
            };
        case "keyValue":
            return {
                _hid:  generateTemporaryHid("Field_keyValue"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Key Value",
                name: "newFieldKeyValue",
                type:  "field",
                optional: false,
                items: {},
            };
        case "asset":
            return {
                _hid:  generateTemporaryHid("Field_asset"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Asset",
                name: "newFieldAsset",
                type:  "field",
                optional: false,
                // Placeholder like reference.type — the user picks the
                // AssetType in FieldEdit right after the drop.
                assetType: "",
            };
        case "vocabulary":
            return {
                _hid:  generateTemporaryHid("Field_vocabulary"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Selection List",
                name: "newFieldSelectionList",
                type:  "field",
                optional: true,
                // Placeholder — the vocabulary is picked in FieldEdit after the drop.
                vocabulary: "",
            };
        case "phone":
            return {
                _hid:  generateTemporaryHid("Field_phone"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Phone",
                name: "newFieldPhone",
                type:  "field",
                optional: true,
            };
        case "dateOnly":
            return {
                _hid:  generateTemporaryHid("Field_dateOnly"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Date",
                name: "newFieldDateOnly",
                type:  "field",
                optional: true,
            };
        case "percentage":
            return {
                _hid:  generateTemporaryHid("Field_percentage"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Percentage",
                name: "newFieldPercentage",
                type:  "field",
                optional: true,
            };
        case "measure":
            return {
                _hid:  generateTemporaryHid("Field_measure"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Measure",
                name: "newFieldMeasure",
                type:  "field",
                optional: true,
                options: {
                    // Placeholder — the dimension is picked in FieldEdit after the drop.
                    dimension: "count",
                },
            };
        case "dateRange":
            // No default value and no unique, the api refuses both for a date range.
            return {
                _hid:  generateTemporaryHid("Field_dateRange"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Date Range",
                name: "newFieldDateRange",
                type:  "field",
                optional: true,
            };
        case "dynamicDocumentSchema":
            return {
                _hid:  generateTemporaryHid("Field_dynamicDocumentSchema"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Schema",
                name: "newFieldSchema",
                type:  "field",
                optional: true,
            };
        case "dynamicDocumentValues":
            return {
                _hid:  generateTemporaryHid("Field_dynamicDocumentValues"),
                fieldType: fieldType,
                bundle: bundle,
                label: "New Field Values",
                name: "newFieldValues",
                type:  "field",
                optional: true,
                // Placeholders — the sibling reference and the schema field on
                // the referenced entity are picked in FieldEdit after the drop.
                schemaSource: { referenceField: "", schemaField: "" },
            };
        case "string":
        case "date":
        case "number":
        case "boolean":
        case "serial":
        case "password":
        case "secret":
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