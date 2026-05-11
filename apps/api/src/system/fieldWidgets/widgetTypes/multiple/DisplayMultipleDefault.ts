import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283a677b7f8f87363a48597",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__multiple",
    name: "multipleDefaultDisplay",
    label: "Multiple Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        hideItemsLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            optional: true,
            name: "hideItemsLabel",
            label: "Hide Items Label",
        },
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayMultipleDefault;