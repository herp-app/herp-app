import type { ExpressionType } from "herp-expressions";
import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The core bindings input for `keyValue` fields: each entry binds a field inside a sibling
 * structure (a list of blocks or documents, or a single block) to an expression edited with the
 * standard pill picker. Keys follow the bindings key format of `herp-types/utils`
 * (`<item id>/<block key>.<path>`, `<indices>/<path>`, or the bare path without a list); the
 * consumer (an app, a workflow node) resolves the expressions. The web renders it with
 * `FieldKeyValueBindings`.
 */

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/**
 * Every pill type the expression picker can offer, as the scope's choices: `text` is plain text
 * and a `depending` pill is never offered. Typed by ExpressionType so a new pill type must be added.
 */
const PILL_TYPES: Record<Exclude<ExpressionType, "text" | "depending">, string> = {
    context: "Context value",
    date: "Date",
    config: "Server configuration",
    user: "User",
    index: "Counter",
    parentIndex: "Parent counter",
    generate: "Generated text",
    link: "Link",
    menuLink: "Menu link",
    translation: "Translation",
    translate: "Translate text",
    mention: "Mention",
};

const InputKeyValueBindings: IFieldWidgetType = {
    _hid: "FieldWidgetType.6adbdc9282f4ab741b4cd837",
    type: "fieldWidgetType",
    bundle: BUNDLE,
    widgetType: "input",
    forFieldsOf: "Field__keyValue",
    name: "keyValueBindings",
    label: "Bindings",
    description: "Binds fields of a sibling structure (blocks of a list, or a single block) to expressions picked from the context",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        targetField: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "string",
            name: "targetField",
            label: "Target structure field",
            description: "Dot path of field keys from this field's document to the field holding the structure, e.g. steps, step or calculationBlocks.blocks. The items of the last list on the path are what a binding points at.",
        },
        bindableFields: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "multiple",
            name: "bindableFields",
            label: "Bindable fields",
            description: "Paths inside an item that may be bound, block key first (print.printFile, or print for every field of the block). Every field when empty.",
            optional: true,
            items: {
                type: "field",
                bundle: BUNDLE,
                fieldType: "string",
                name: "bindableField",
                label: "Field path",
            },
        },
        dataInputScope: {
            type: "field",
            bundle: BUNDLE,
            fieldType: "document",
            name: "dataInputScope",
            label: "Picker scope",
            description: "Narrows what the expression picker offers, on top of the form's own scope",
            optional: true,
            fields: {
                contextKeys: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "multiple",
                    name: "contextKeys",
                    label: "Context keys",
                    description: "Context keys the picker offers, e.g. hostContext. Every key when empty.",
                    optional: true,
                    items: {
                        type: "field",
                        bundle: BUNDLE,
                        fieldType: "string",
                        name: "contextKey",
                        label: "Context key",
                    },
                },
                excludeContextKeys: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "multiple",
                    name: "excludeContextKeys",
                    label: "Hidden context keys",
                    description: "Context keys the picker never offers",
                    optional: true,
                    items: {
                        type: "field",
                        bundle: BUNDLE,
                        fieldType: "string",
                        name: "excludeContextKey",
                        label: "Context key",
                    },
                },
                pillTypes: {
                    type: "field",
                    bundle: BUNDLE,
                    fieldType: "multiple",
                    name: "pillTypes",
                    label: "Pill types",
                    description: "Pill types the picker offers. Every type the field allows when empty.",
                    optional: true,
                    items: {
                        type: "field",
                        bundle: BUNDLE,
                        fieldType: "enumeration",
                        name: "pillType",
                        label: "Pill type",
                        items: PILL_TYPES,
                    },
                },
            },
        },
    },
    exampleConfiguration: {
        _hid: "",
        targetField: "steps",
        bindableFields: ["print.printFile"],
        dataInputScope: { _hid: "", contextKeys: ["hostContext"], pillTypes: ["context"] },
    },
};

export default InputKeyValueBindings;
