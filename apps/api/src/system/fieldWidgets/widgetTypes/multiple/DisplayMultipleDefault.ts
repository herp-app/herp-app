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
        displayBox: widgetPreset.displayBox,
        hideItemsLabel: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            optional: true,
            name: "hideItemsLabel",
            label: "Hide Items Label",
        },
        variant: widgetPreset.displayVariant,
        // Override the display widget used for each item. Empty → the item's
        // own default display widget.
        itemWidget: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "itemWidget",
            label: "Item widget",
            description: "Widget used to render each item. Empty falls back to the item's default.",
            optional: true,
            reference: { type: "FieldWidget" },
        },
    },
};

export default DisplayMultipleDefault;