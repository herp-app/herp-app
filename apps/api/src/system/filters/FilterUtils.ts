import { FILTER_NOT_FIELD, FILTER_OPERATORS, FILTER_REGEX_OPTIONS_FIELD, filterOperatorKeysForFieldType } from "herp-types";
import type { FilterMode } from "herp-types";
import type { IField } from "../fields/Field.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { ISchema } from "../schemas/ISchema.js";
import { isOfType } from "../utils/helper.js";

// Operator sets, labels and names come from the SHARED module
// herp-types/filterOperators — the single source the web-side condition
// builders consume too. This file only owns the api Field/ISchema
// construction around them.

export function getFiltersForField(fieldToFilter: IField, mode: FilterMode = "filter", options?: {disable$not?: boolean}): ISchema {
    let field = {...fieldToFilter};

    // Filtering by a field must stay possible even when the field itself is
    // read-only on a record (e.g. audit fields like createdBy carry
    // `options.disabled`). Otherwise the filter value input renders disabled
    // and the condition can't be entered. Strip it on the filter value field.
    if (mode === "filter" && (field as IField & { options?: { disabled?: boolean } }).options?.disabled) {
        field = { ...field, options: { ...(field as IField & { options?: object }).options, disabled: false } };
    }

    let fieldFilters: ISchema = {};

    // "filter" mode serves the full operator set, "form" mode the per-type set.
    const conditions = filterOperatorKeysForFieldType(field.fieldType, mode);

    // Single-value operators ($eq / $ne, and each $in item) on a FieldMultiple
    // must be typed by the ITEMS field, not the multiple wrapper. Otherwise an
    // asset/reference item value stays a raw hid string on the wire — the
    // adapter only converts hid→ObjectId for `reference`/`asset` field types,
    // never for `multiple` — so e.g. `{printFiles: {$eq: <assetHid>}}` never
    // matches the stored ObjectId elements (this broke asset "used in" lookups
    // for FieldMultiple(items: asset)). Mongo matches a scalar against array
    // elements, so a single item value is the correct shape.
    const singleValueField: IField =
        (field.fieldType === "multiple" && isOfType<IFieldMultiple>(field, "items") && typeof (field as IFieldMultiple).items !== "string")
            ? (field as IFieldMultiple).items as IField
            : field;

    if (!options?.disable$not) {
        fieldFilters.$not = {
            ...field,
            fieldType: "document",
            name: FILTER_NOT_FIELD.name,
            label: FILTER_NOT_FIELD.label,
            protected: false,
            optional: true,
            defaultValue: undefined,
            fields: getFiltersForField(fieldToFilter, mode, {disable$not: true}),
        };
    }

    if (conditions.includes("$eq")) {
        fieldFilters.$eq = {
            ...singleValueField,
            name: FILTER_OPERATORS.$eq.name,
            label: FILTER_OPERATORS.$eq.label,
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? singleValueField.defaultValue : undefined,
        };
    }

    if (conditions.includes("$ne")) {
        fieldFilters.$ne = {
            ...singleValueField,
            name: FILTER_OPERATORS.$ne.name,
            label: FILTER_OPERATORS.$ne.label,
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? singleValueField.defaultValue : undefined,
        };
    }

    if (conditions.includes("$in")) {
        const fieldForIn = singleValueField;

        // The $in items are single-valued — propagate field.defaultValue only when
        // it is itself single (not an Array from a multiple-typed source field).
        const itemDefault = mode === "form" && !Array.isArray(field.defaultValue)
            ? field.defaultValue
            : undefined;

        fieldFilters.$in = {
            name: FILTER_OPERATORS.$in.name,
            label: FILTER_OPERATORS.$in.label,
            type: "field",
            fieldType: "multiple",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            optional: true,
            items: {
                ...fieldForIn,
                name: fieldForIn.name,
                label: fieldForIn.label,
                protected: false,
                defaultValue: itemDefault,
            }
        };
    }

    if (conditions.includes("$regex") ) {
        fieldFilters.$regex = {
                ...field,
                name: FILTER_OPERATORS.$regex.name,
                label: FILTER_OPERATORS.$regex.label,
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    // Companion to `$regex`: regex flags in the portable `{ $regex, $options }`
    // form (e.g. `"i"` for a case-insensitive contains) — valid in MongoDB AND
    // in mingo-backed in-memory lists (/bundles, /entities), unlike inline
    // `(?i)` flags which JS RegExp rejects. Whitelisted here so Schema.build
    // does not silently strip it from request filters; filter FORMS
    // (mode "form") deliberately do not render an operator input for it.
    if (conditions.includes("$regex") && mode === "filter") {
        fieldFilters.$options = {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: FILTER_REGEX_OPTIONS_FIELD.name,
            label: FILTER_REGEX_OPTIONS_FIELD.label,
            protected: false,
            optional: true,
        };
    }

    if (conditions.includes("$gt")) {
        fieldFilters.$gt = {
                ...field,
                name: FILTER_OPERATORS.$gt.name,
                label: FILTER_OPERATORS.$gt.label,
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$gte")) {
        fieldFilters.$gte = {
                ...field,
                name: FILTER_OPERATORS.$gte.name,
                label: FILTER_OPERATORS.$gte.label,
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$lt")) {
        fieldFilters.$lt = {
                ...field,
                name: FILTER_OPERATORS.$lt.name,
                label: FILTER_OPERATORS.$lt.label,
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$lte")) {
        fieldFilters.$lte = {
                ...field,
                name: FILTER_OPERATORS.$lte.name,
                label: FILTER_OPERATORS.$lte.label,
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$exists") && field.optional === true) {
        fieldFilters.$exists = {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: FILTER_OPERATORS.$exists.name,
            label: FILTER_OPERATORS.$exists.label,
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? true : undefined,
        };
    }

    return fieldFilters;
}