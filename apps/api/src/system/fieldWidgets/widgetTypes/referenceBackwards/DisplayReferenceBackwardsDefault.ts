import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The default display widget type of a backwards reference: the label of the referencing
 * record, which the label override (`labelTemplate`) may replace.
 */

const DisplayReferenceBackwardsDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.62bab957b419df63d78bedb4",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__referenceBackwards",
    name: "referenceBackwardsDefaultDisplay",
    label: "Reference Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        labelTemplate: referenceLabelOverride("Field__string.6b095f0990ec68ba6988b7b2"),
    },
};

export default DisplayReferenceBackwardsDefault;