import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * Renders the fields a referenced record defines, so a record can be filled
 * against a schema that only exists at runtime — e.g. a variant filling the
 * properties its product declares.
 */
const InputDynamicDocumentValuesDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a86d6ffffe01840825e37ed",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__dynamicDocumentValues",
    name: "dynamicDocumentValuesInputDefault",
    label: "Linked fields",
    description: "Form for the fields the referenced record defines",
    configurationSchema: {
        emptyHint: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "emptyHint",
            label: "Empty hint",
            description: "Shown while the reference carrying the schema is still empty",
            optional: true,
        },
        defaultsFrom: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "document",
            name: "defaultsFrom",
            label: "Prefill defaults",
            description: "While this field is still empty, copy a referenced record's values as editable defaults. Both entries must be set; values the user entered are never overwritten.",
            optional: true,
            fields: {
                referenceField: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    name: "referenceField",
                    label: "Reference field key",
                    description: "Schema-level KEY of the sibling reference pointing to the record that provides the defaults — the key the entity maps the field under, not the field config's name (the same config may hang under different keys per entity)",
                    optional: true,
                },
                valuesField: {
                    type: "field",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    name: "valuesField",
                    label: "Values field key",
                    description: "Schema-level KEY of the field on the referenced record whose value map is copied — again the entity's key, not the field config's name",
                    optional: true,
                },
            },
        },
    },
};

export default InputDynamicDocumentValuesDefault;
