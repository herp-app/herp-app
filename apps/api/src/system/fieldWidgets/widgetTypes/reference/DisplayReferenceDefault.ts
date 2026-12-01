import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The default display widget type of a reference: the label of the referenced record. The
 * label override (`labelTemplate`) may hold pills of the referenced record, else the record shows its
 * own label.
 */

const DisplayReferenceDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283793bf9d3d7a91279cbd5",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__reference",
    name: "referenceDefaultDisplay",
    label: "Reference Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        // This setting had its hid before the other reference widget types got it, so it keeps it.
        labelTemplate: referenceLabelOverride("Field__string.6283793bf9d3d7a91279cbd6"),
    },
};

export default DisplayReferenceDefault;
