import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Shows stored dynamic values as "label: value" lines. Labels come from the
 * runtime schema of the record the sibling reference points at (resolved like
 * the input widget resolves it); an entry the schema no longer defines falls
 * back to its key, so stored records stay readable.
 */
const DisplayDynamicDocumentValuesDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a8c5e114f7a8d1e079e89d0",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__dynamicDocumentValues",
    name: "dynamicDocumentValuesDefaultDisplay",
    label: "Linked fields Display",
    description: "Label/value lines resolved through the referenced record's schema",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplayDynamicDocumentValuesDefault;
