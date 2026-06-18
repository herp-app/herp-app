import type { IField } from "../fields/Field.js";
import type { IFieldMultiple } from "../fields/fields/FieldMultiple.js";
import type { ISchema } from "../schemas/ISchema.js";
import { isOfType } from "../utils/helper.js";

const conditionsPerField: {[key: string]: Array<"$eq" | "$ne" | "$in" | "$regex" | "$gt" | "$gte" | "$lt" | "$lte" | "$exists">} = {
    "block": ["$eq", "$exists"],
    "boolean": ["$eq", "$ne"],
    "hid": ["$eq", "$in", "$exists"],
    "string": ["$eq", "$regex", "$exists"],
    "serial": ["$eq", "$regex"],
    "enumeration": ["$in", "$exists"],
    // `$eq` matches a single referenced hid directly — simpler than `$in`
    // (whose value field is an array) when filtering by one reference, e.g.
    // `createdBy $eq {{context(currentUser:/currentUser)}}`.
    "reference": ["$eq", "$in", "$exists"],
    "number": ["$eq", "$gt", "$gte", "$lt", "$lte", "$exists"],
    "date": ["$gt", "$lt", "$exists"],
    "multiple": ["$in"],
};


export function getFiltersForField(fieldToFilter: IField, mode: "form" | "filter" = "filter", options?: {disable$not?: boolean}): ISchema {
    let field = {...fieldToFilter};

    // Filtering by a field must stay possible even when the field itself is
    // read-only on a record (e.g. audit fields like createdBy carry
    // `options.disabled`). Otherwise the filter value input renders disabled
    // and the condition can't be entered. Strip it on the filter value field.
    if (mode === "filter" && (field as IField & { options?: { disabled?: boolean } }).options?.disabled) {
        field = { ...field, options: { ...(field as IField & { options?: object }).options, disabled: false } };
    }

    let fieldFilters: ISchema = {};

    let conditions = conditionsPerField[field.fieldType] ? conditionsPerField[field.fieldType] : ["$eq"];

    if (!options?.disable$not) {
        fieldFilters.$not = {
            ...field,
            fieldType: "document",
            name: "not",
            label: "Not",
            protected: false,
            optional: true,
            defaultValue: undefined,
            fields: getFiltersForField(fieldToFilter, mode, {disable$not: true}),
        };
    }

    // filter mode sets conditions to all conditions
    if (mode === "filter") {
        conditions = ["$eq", "$ne", "$in", "$regex", "$gt", "$lt", "$gte", "$lte", "$exists"];
    }

    if (conditions.includes("$eq")) {
        fieldFilters.$eq = {
            ...field,
            name: "equal",
            label: "equal",
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$ne")) {
        fieldFilters.$ne = {
            ...field,
            name: "notEqual",
            label: "not equal",
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$in")) {
        let fieldForIn = field;

        if (field.fieldType === "multiple" && isOfType<IFieldMultiple>(field, "items")) {
            // After the Hid-string refactor, `field.items` is either a hid
            // string (the new persisted shape — keep the outer multiple as
            // the filter target) or a populated IField object (drill in).
            fieldForIn = typeof field.items === "string" ? field : field.items;
        }

        // The $in items are single-valued — propagate field.defaultValue only when
        // it is itself single (not an Array from a multiple-typed source field).
        const itemDefault = mode === "form" && !Array.isArray(field.defaultValue)
            ? field.defaultValue
            : undefined;

        fieldFilters.$in = {
            name: "in",
            label: "one of",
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
                name: "regex",
                label: "contains",
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$gt")) {
        fieldFilters.$gt = {
                ...field,
                name: "gt",
                label: "greater than",
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$gte")) {
        fieldFilters.$gte = {
                ...field,
                name: "gte",
                label: "greater than or equal",
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$lt")) {
        fieldFilters.$lt = {
                ...field,
                name: "lt",
                label: "lower than",
                protected: false,
                optional: true,
                defaultValue: mode === "form" ? field.defaultValue : undefined,
        };
    }

    if (conditions.includes("$lte")) {
        fieldFilters.$lte = {
                ...field,
                name: "lte",
                label: "lower than or equal",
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
            name: "exists",
            label: "exists",
            protected: false,
            optional: true,
            defaultValue: mode === "form" ? true : undefined,
        };
    }

    return fieldFilters;
}