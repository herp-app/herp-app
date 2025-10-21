import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputReferenceDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cb10a2f2a48156ea2b8ef",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__reference",
    name: "referenceInputDefault",
    label: "Reference Select Box",
    configurationSchema: {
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

export default InputReferenceDefault;