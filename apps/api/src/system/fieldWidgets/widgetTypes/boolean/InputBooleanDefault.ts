import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputBooleanDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283ac35bbecd5dac8bf3451",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__boolean",
    name: "booleanDefault",
    label: "Checkbox",
    description: "A Checkbox to tag on or off",
    configurationSchema: {
        hideLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "hideLabel",
            label: "Hide Label",
            description: "Hides the label in a form",
            optional: true,
        },
    },
};

export default InputBooleanDefault;