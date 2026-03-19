import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputKeyValueDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.68123a01b3f4e7a1c0d6a001",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__keyValue",
    name: "keyValueDefault",
    label: "Key Value Default",
    description: "A list of key-value pairs where keys are text and values use the configured field type",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
    },
};

export default InputKeyValueDefault;
