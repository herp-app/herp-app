import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputEnumerationMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.61ee701cab7c017edfedf4b3",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__enumeration",
    name: "tagsInput",
    label: "Tags",
    multiple: true,
    configurationSchema: {
        colors: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "keyValue",
            name: "colors",
            label: "Colors of the tags",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "color",
                label: "Color of the label",
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e040",
                defaultDisplayWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e041",
            }
        },
    }
};

export default InputEnumerationMultipleTags;