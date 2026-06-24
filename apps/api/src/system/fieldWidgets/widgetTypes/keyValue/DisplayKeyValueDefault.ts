import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayKeyValueDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.68123a01b3f4e7a1c0d6a002",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__keyValue",
    name: "keyValueDefaultDisplay",
    label: "Key Value Default Display",
    description: "Displays key-value pairs",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
    },
};

export default DisplayKeyValueDefault;
