import { IFieldWidgetType } from "../../FieldWidgetType";
import widgetPreset from "../widgetPresets";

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
        hideLabel: widgetPreset.hideLabel,
    }
};

export default DisplayBlockDefault;