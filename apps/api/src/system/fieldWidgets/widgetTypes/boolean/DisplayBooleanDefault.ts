import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayBooleanDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283ac55c90b46975df3c679",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__boolean",
    name: "booleanDefaultDisplay",
    label: "Boolean Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayBooleanDefault;