import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Display widget for a `multiple` field: builds one inline markdown string from
 * its items. Each item is rendered via `itemText` (expressions resolve against
 * the item — for reference items the populated referenced content), joined by
 * `separator`.
 */
const DisplayMultipleText: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000085",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__multiple",
    name: "multipleTextDisplay",
    label: "Items Text",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        // Per-item markdown template. Pills reference each item's fields under
        // `referencedContent` (the config form registers the items' schema).
        itemText: {
            _hid: "Field__string.6a0000000000000000000086",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "itemText",
            label: "Item text (markdown)",
            description: "Rendered per item; expressions resolve against each item's fields.",
            optional: true,
        },
        separator: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "separator",
            label: "Separator",
            description: "Text inserted between items (e.g. \", \" or \" · \").",
            optional: true,
        },
    },
};

export default DisplayMultipleText;
