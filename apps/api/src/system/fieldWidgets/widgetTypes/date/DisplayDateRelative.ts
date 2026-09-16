import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * LEGACY — superseded by DisplayDateDefault, which shows either form (option
 * `defaultMode: relative` gives this widget's behaviour) and lets the user
 * switch by click. Kept registered so existing configurations of other
 * installations keep rendering; the web renders it through the same
 * component. Remove once no configuration references it anymore.
 */
const DisplayDateRelative: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000088",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__date",
    name: "dateRelativeDisplay",
    label: "Relative Date (legacy)",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayDateRelative;
