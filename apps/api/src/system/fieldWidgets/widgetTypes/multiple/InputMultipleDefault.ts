import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283a57bb7fe2f927f8d5d20",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__multiple",
    name: "multipleInputDefault",
    label: "Multiple Default",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        hideItemsLabel: {
            ...widgetPreset.hideLabel,
            name: "hideItemsLabel",
            label: "Hide Items Label",
        },
        sortable: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "sortable",
            label: "Items sortable",
            optional: true,
        },
        columns: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "columns",
            label: "Item Columns",
            optional: true,
            description: "Sets the number columns where the items will be set."
        },
        // Override the input widget used for each item. Empty → the item's own
        // default input widget.
        itemWidget: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "itemWidget",
            label: "Item widget",
            description: "Widget used to render each item input. Empty falls back to the item's default.",
            optional: true,
            reference: { type: "FieldWidget" },
        },
    }
};

export default InputMultipleDefault;