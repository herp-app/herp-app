import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayEnumerationDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283a9f7ab7ea5c06a410dfb",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__enumeration",
    name: "enumerationDefaultDisplay",
    label: "Enumeration Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayEnumerationDefault;