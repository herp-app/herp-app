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
    },
};

export default InputDynamicDocumentValuesDefault;
