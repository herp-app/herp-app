import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * The authoring surface for a schema stored on a record — e.g. a product's
 * attribute definition. Lets a user add, configure and remove entries without
 * touching any configuration file, which is the whole point of the
 * `dynamicDocumentSchema` field type.
 */
const InputDynamicDocumentSchemaDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a86b59529d959253aa7fa42",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__dynamicDocumentSchema",
    name: "dynamicDocumentSchemaInputDefault",
    label: "Field manager",
    description: "Add, configure and remove the fields this record defines",
    configurationSchema: {
        addLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "addLabel",
            label: "Add button text",
            description: "Wording for the add button, e.g. \"Add attribute\"",
            optional: true,
        },
        emptyHint: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "emptyHint",
            label: "Empty hint",
            description: "Shown while no field has been defined yet",
            optional: true,
        },
    },
};

export default InputDynamicDocumentSchemaDefault;
