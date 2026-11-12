import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file Input widget of a list of field keys: picks several fields of an entity at once, from a
 * searchable list with checkboxes that stays open, and shows the picked ones as chips. The entity
 * comes from a reference field of the same form, as with the single field selector
 * (InputStringFieldSelector). Top-level fields only.
 */
const InputStringMultipleFieldSelector: IFieldWidgetType = {
    _hid: "FieldWidgetType.6af43532ca6cf70b30b86064",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    name: "stringMultipleFieldSelector",
    label: "Field selector (multiple)",
    description: "Pick several fields of an entity that a reference field of the same form names",
    multiple: true,
    configurationSchema: {
        entityField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            optional: true,
            name: "entityField",
            label: "Entity reference field",
            description: "The field that holds the entity reference: a sibling's name (default: entity), or a path from the form root starting with / (e.g. /targetEntity)",
        },
    },
    exampleConfiguration: { entityField: "entity" },
};

export default InputStringMultipleFieldSelector;
