import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayEnumerationMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.61ee70a5399d147f6693b1ab",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__enumeration",
    name: "tagsDisplay",
    label: "Tags",
    multiple: true,
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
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
                label: "Color of the tag",
                defaultInputWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e040",
                defaultDisplayWidget: "FieldWidget.67ce1a01b3f4e7a1c0d5e041",
            }
        },
    }
};

export default DisplayEnumerationMultipleTags;