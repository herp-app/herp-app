import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayPercentageDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8dfe2bfce09eb04ab2e56a",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__percentage",
    name: "default",
    label: "Default",
    description: "Locale-formatted percent value.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayPercentageDefault;
