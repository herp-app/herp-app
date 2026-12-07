import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file Input widget of a list of field keys: picks several fields of an entity at once, from a
 * searchable list with checkboxes that stays open, and shows the picked ones as chips. The entity
 * comes from a reference field of the same form, as with the single field selector
 * (InputStringFieldSelector). The list offers top-level fields only. With the option `paths` an
 * admin can also type a dotted path into a field (customer._label) or a record key (_label, _hid);
 * it is off by default. The option `fieldTypes` narrows the list to fields of the named types; a
 * typed path must then start with one of them.
 * System only: the designer does not offer it, and an app wires it in the configuration it ships.
 */
const InputStringMultipleFieldSelector: IFieldWidgetType = {
    _hid: "FieldWidgetType.6af43532ca6cf70b30b86064",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    systemOnly: true,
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
        paths: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            optional: true,
            name: "paths",
            label: "Allow typed paths",
            description: "Also take a typed path into a field of the entity, entered with Enter (e.g. customer._label). The path must start with a field of the entity; the record keys _label and _hid are taken too.",
        },
        fieldTypes: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            optional: true,
            name: "fieldTypes",
            label: "Field types",
            description: "Only fields of these types are offered (e.g. string, reference). Every field when empty.",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "fieldType",
                label: "Field type",
            },
        },
    },
    exampleConfiguration: { entityField: "entity" },
};

export default InputStringMultipleFieldSelector;
