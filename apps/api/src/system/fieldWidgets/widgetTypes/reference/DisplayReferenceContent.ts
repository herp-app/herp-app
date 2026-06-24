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
        displayBox: widgetPreset.displayBox,
        display: {
            type: "field",
            fieldType: "reference",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "displayToDisplay",
            label: "Display to use",
            reference: {
                type: "Display",
                // Restrict the picker to Displays whose entity matches the
                // host field's `reference.type` (a content-type string of
                // shape `Content__<bundleName>__<entityName>`). The host
                // field is the one being configured in FieldEdit, so its
                // form-values are exposed via the standard `formValues`
                // context. The filter relies on Entity exposing a
                // `contentType` value at populate time; entries without
                // it stay invisible until the backend wires that up.
                filter: '{"entity.contentType": {"$eq": "{{context(formValues:/reference/type)}}"}}',
            },
            optional: true,
        }
    },
};

export default DisplayReferenceDisplay;