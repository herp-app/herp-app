import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputStringTextarea: IFieldWidgetType = {
    _hid: "FieldWidgetType.61b9e2a62bc24cb4aa9440e7",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    name: "multiLine",
    label: "Textarea",
    description: "Adds a area to generate text with linebreaks",
    configurationSchema: {
        autoResize: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "autoResize",
            label: "Auto Resize",
            defaultValue: true,
        },
        minRows: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "minRows",
            label: "Minimum Row Height",
            optional: true,
        },
        maxRows: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "maxRows",
            label: "Max Row Height",
            description: "Height after auto resize behavior stops to grow",
            optional: true,
        },
    }
};

export default InputStringTextarea;