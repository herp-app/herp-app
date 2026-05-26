import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputDocumentEmbedded: IFieldWidgetType = {
    _hid: "FieldWidgetType.6356a01ae5d9fc744bfe07e0",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__document",
    name: "documentEmbedded",
    label: "Document Embedded Input",
    configurationSchema: {
        layoutEmbedded: {
            type: "field",
            fieldType: "reference",
            name: "embedded",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            label: "Layout Embedded",
            description: "A Layout Embedded to use as embedded input widget",
            reference: {
                type: "LayoutEmbedded"
            },
        },
        hideLabel: widgetPreset.hideLabel,
        disableCard: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "disableCard",
            label: "Disable Card Look?",
            optional: true,
        },
    }
};

export default InputDocumentEmbedded;