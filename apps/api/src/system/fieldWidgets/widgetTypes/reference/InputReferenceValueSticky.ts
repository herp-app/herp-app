import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputReferenceValueSticky: IFieldWidgetType = {
    _hid: "FieldWidgetType.67ce1a01b3f4e7a1c0d5f001",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__reference",
    name: "referenceInputValueSticky",
    label: "Reference Sticky Select Box",
    description: "Like the default reference select box, but remembers the last selected value and prefills it on next use.",
    configurationSchema: {
        storageKey: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "storageKey",
            label: "Storage Key",
            description: "Shared key for sticky default. Fields with the same key share the same remembered value.",
            optional: true,
        },
        labelField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "labelField",
            label: "Label Field",
            description: "The key of the field that should be used as label. To combine multiple fields use dot notation and comma as a separator",
            optional: true,
        },
        localFilter: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "filter",
            name: "localFilter",
            label: "Local Filter",
            description: "Show only options passing this filter. An \"show all\" button still exposes all options.",
            optional: true,
        },
    },
};

export default InputReferenceValueSticky;
