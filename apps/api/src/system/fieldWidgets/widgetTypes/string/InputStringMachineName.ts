import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputStringMachineName: IFieldWidgetType = {
    _hid: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e005",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    name: "stringMachineName",
    label: "Machine readable name",
    description: "System specific widget that auto generates machine readable names for internal usage",
    configurationSchema: {
        sourceField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "sourceField",
            label: "Generated from",
            description: "Name of the field the machine name is derived from. Empty = \"label\", "
                + "the name most entities give their readable title.",
            optional: true,
        },
    },
};

export default InputStringMachineName;
