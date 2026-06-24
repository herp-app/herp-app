import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Relative-time date display widget — renders "5 minutes ago" / "in 3 days"
 * via the translation layer (with a `$count` variable), so the phrasing
 * localizes.
 */
const DisplayDateRelative: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000088",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__date",
    name: "dateRelativeDisplay",
    label: "Relative Date",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayDateRelative;
