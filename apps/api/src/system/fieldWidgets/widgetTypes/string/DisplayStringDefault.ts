import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayStringDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6278f377f8755779ff3fbb85",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__string",
    name: "stringDefaultDisplay",
    label: "String Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
        maxLength: widgetPreset.maxStringLength,
    },
};

export default DisplayStringDefault;