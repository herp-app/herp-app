import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayPasswordDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283af9af2c0e4b535ea3441",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__password",
    name: "passwordDefaultDisplay",
    label: "Password Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayPasswordDefault;