import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayDocumentDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.627ccec6bfd48e67365264fe",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__document",
    name: "documentDefaultDisplay",
    label: "Subfields as a string chain",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
    }
};

export default DisplayDocumentDefault;