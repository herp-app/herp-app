import { IFieldWidgetType } from "../../FieldWidgetType";
import widgetPreset from "../widgetPresets";

const InputStringDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6278e30659d65733ff7a1588",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__string",
    name: "stringDefault",
    label: "StringDefault",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        maxLength: widgetPreset.maxStringLength,
    }
};

export default InputStringDefault;