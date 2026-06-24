import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayBlockDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cb9fb5b21665cf0af70ed",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__block",
    name: "displayBlockDefault",
    label: "Blocks Label",
    description: "Shows the label of the selected block",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
    }
};

export default DisplayBlockDefault;