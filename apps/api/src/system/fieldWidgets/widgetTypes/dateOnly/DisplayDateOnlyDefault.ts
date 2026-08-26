import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayDateOnlyDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8dff144bdd94eaaec29aea",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__dateOnly",
    name: "default",
    label: "Default",
    description: "Locale-formatted calendar date.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayDateOnlyDefault;
