import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file Input widget that lets an admin pick a field key of a referenced entity instead of typing
 * it. The entity comes from a reference field of the same form: a sibling in the same document by
 * default, or any field from the form root (`/targetEntity`, `/a.b`). Used by the timeline plug-in
 * config and by apps that name fields of an entity in their own records (the gateway's output,
 * input, filter and sort fields). Top-level fields only; dotted paths are a later option. The
 * option `fieldTypes` narrows the list to fields of the named types.
 * System only: the designer does not offer it, and an app wires it in the configuration it ships.
 */
const InputStringFieldSelector: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a27e00200000000000000d1",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    systemOnly: true,
    name: "stringFieldSelector",
    label: "Field selector",
    description: "Pick a field of an entity that a reference field of the same form names",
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

export default InputStringFieldSelector;
