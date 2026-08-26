import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayPhoneDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8dfff42bbf5617f861dd99",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__phone",
    name: "default",
    label: "Default",
    description: "Formatted phone number, linked as tel:.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayPhoneDefault;
