import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The "Tags" display widget type of a multiple enumeration: each value as a chip in the colour
 * and with the icon of its item. The colour comes from the field's items (the widget no longer
 * holds a key → colour map); "Tag" is the single-value variant.
 */

const DisplayEnumerationMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.61ee70a5399d147f6693b1ab",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__enumeration",
    name: "tagsDisplay",
    label: "Tags",
    multiple: true,
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
    }
};

export default DisplayEnumerationMultipleTags;