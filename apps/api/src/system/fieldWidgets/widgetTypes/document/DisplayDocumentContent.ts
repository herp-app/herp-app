import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayDocumentContent: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cd741d0872e395735d841",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__document",
    name: "documentDefaultContent",
    label: "Subfields as String",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        // Optional herp-expressions template authored via DataInput. Pills
        // reference the document's own subfields under the "documentValues" data
        // context (the widget config form registers it from the outer
        // FieldDocument) and may also reference outer-scope keys like
        // "contentValues"/"currentUser". At runtime `FieldDocumentContent`
        // resolves this string against the live DataContext chain with
        // "documentValues" injected. Leave empty to keep the legacy
        // "label: value" chain rendering.
        template: {
            _hid: "Field__string.627cd741d0872e395735d842",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "template",
            label: "Template",
            description: "Resolve dynamic values from the document's fields. Leave empty for the default label/value chain.",
            optional: true,
        },
    }
};

export default DisplayDocumentContent;