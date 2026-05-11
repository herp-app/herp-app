import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayReferenceDisplay: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cb090a66a6b8aabda1533",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__reference",
    name: "referenceContentDisplay",
    label: "Display Content",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        display: {
            type: "field",
            fieldType: "reference",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "displayToDisplay",
            label: "Display to use",
            reference: {
                type: "Display",
            },
            optional: true,
        }
    },
};

export default DisplayReferenceDisplay;