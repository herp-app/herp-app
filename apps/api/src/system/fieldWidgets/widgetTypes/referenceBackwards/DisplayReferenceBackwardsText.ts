import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Backwards-reference variant of the "Reference Text" display widget: renders a
 * user-authored markdown template resolved against the back-referenced entity's
 * fields (`field` context). Same component as the forward
 * FieldReferenceTextDisplay — only the host field type differs.
 */
const DisplayReferenceBackwardsText: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000082",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__referenceBackwards",
    name: "referenceBackwardsTextDisplay",
    label: "Reference Text",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        text: {
            _hid: "Field__string.6a0000000000000000000084",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "text",
            label: "Text (markdown)",
            description: "Markdown composed from the back-referenced entity's fields via expressions.",
            optional: true,
        },
    },
};

export default DisplayReferenceBackwardsText;
