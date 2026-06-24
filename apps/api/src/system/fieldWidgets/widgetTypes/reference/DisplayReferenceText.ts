import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Reference display widget that renders a user-authored MARKDOWN template,
 * resolving expressions against the referenced entity's fields (`field`
 * context) — compose the displayed text freely from the referenced document.
 */
const DisplayReferenceText: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000080",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__reference",
    name: "referenceTextDisplay",
    label: "Reference Text",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        // Markdown template authored via DataInput. Pills reference the LINKED
        // entity's fields under the "field" context (the widget config form
        // fetches the referenced entity's schema and registers it). Plain string
        // input (with the pill picker) — mirrors DisplayReferenceDefault.template;
        // the rendered output is markdown.
        text: {
            _hid: "Field__string.6a0000000000000000000081",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "text",
            label: "Text (markdown)",
            description: "Markdown composed from the referenced entity's fields via expressions.",
            optional: true,
        },
    },
};

export default DisplayReferenceText;
