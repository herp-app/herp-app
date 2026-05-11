import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayBlockContent: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cba49f965e3d5ebdb50ba",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__block",
    name: "displayBlockContent",
    label: "Blocks Content",
    description: "Shows the content of the selected block",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
    }
};

export default DisplayBlockContent;