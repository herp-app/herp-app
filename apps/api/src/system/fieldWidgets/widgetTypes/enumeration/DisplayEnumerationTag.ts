import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The "Tag" display widget type of a single enumeration value: the value as a chip in the
 * colour and with the icon of its item (a status chip), the single-value variant of the "Tags"
 * display of a multiple enumeration. The colour comes from the field's item, not from the widget.
 */
const DisplayEnumerationTag: IFieldWidgetType = {
    _hid: "FieldWidgetType.6af1d5afd88eb8163fd585f6",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__enumeration",
    name: "tagDisplay",
    label: "Tag",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
    },
};

export default DisplayEnumerationTag;
