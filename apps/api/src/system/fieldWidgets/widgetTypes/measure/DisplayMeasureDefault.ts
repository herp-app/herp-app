import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayMeasureDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8d84cb89b110e042f9f9d7",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__measure",
    name: "default",
    label: "Default",
    description: "Amount with its unit symbol.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayMeasureDefault;
