import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The default display widget type of a referenceMultiple: the label of the linked record,
 * which the label override (`labelTemplate`) may replace.
 */

const DisplayReferenceMultipleDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283b01a50894e1fd60293c2",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__referenceMultiple",
    name: "referenceMultipleDefaultDisplay",
    label: "Reference Multiple Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        labelTemplate: referenceLabelOverride("Field__string.6b095f0a70d5cd508f7037dc"),
    },
};

export default DisplayReferenceMultipleDefault;
