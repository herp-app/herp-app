import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayNumberDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283919b4b435487213731d6",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__number",
    name: "numberDefaultDisplay",
    label: "Number Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayNumberDefault;