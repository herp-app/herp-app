import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayReferenceMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283b01a50894e1fd60293c2",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__referenceMultiple",
    name: "referenceMultipleDefaultDisplay",
    label: "Reference Multiple Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayReferenceMultipleDefault;