import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayStringColor: IFieldWidgetType = {
    _hid: "FieldWidgetType.67ce1a01b3f4e7a1c0d5e004",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__string",
    name: "stringColorDisplay",
    label: "String Color Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
    },
};
export default DisplayStringColor;
