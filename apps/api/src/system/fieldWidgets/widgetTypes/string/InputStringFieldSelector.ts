import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * System-only widget: lets an admin pick a field key of a referenced entity
 * (read from a sibling reference field in the same document). Used by the
 * timeline plug-in config. `systemOnly` keeps it out of the user widget chooser.
 */
const InputStringFieldSelector: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a27e00200000000000000d1",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    name: "stringFieldSelector",
    label: "Field selector",
    description: "Pick a field of a referenced entity",
    systemOnly: true,
    // `entityField` names the sibling field (same document) holding the entity
    // reference whose fields are offered — configurable so the widget isn't tied
    // to a field literally called "entity".
    configurationSchema: {
        entityField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            optional: true,
            name: "entityField",
            label: "Entity reference field",
            description: "Name of the sibling field that holds the entity reference (default: entity)",
        },
    },
    exampleConfiguration: { entityField: "entity" },
};

export default InputStringFieldSelector;
