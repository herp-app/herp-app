import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputFilterChips: IFieldWidgetType = {
    _hid: "FieldWidgetType.68234a01b3f4e7a1c0d7f001",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__filter",
    name: "filterChips",
    label: "Filter Chips",
    description: "Displays filter conditions as chips with an edit dialog to build filters",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
    },
};

export default InputFilterChips;
