import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayDocumentContent: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cd741d0872e395735d841",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__document",
    name: "documentDefaultContent",
    label: "Subfields in a Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
    }
};

export default DisplayDocumentContent;