import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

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
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
        labelField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "labelField",
            label: "Label Field",
            description: "The key of the field that should be used as label. To combine multiple fields use dot notation and comma as a separator",
            optional: true,
        },
        // Optional herp-expressions template authored via DataInput. Pills
        // reference the LINKED entity's fields under the "field" context
        // (the widget config form fetches the referenced entity's schema
        // and registers it). At runtime `FieldReferenceDefault` resolves the
        // string against the fetched content. Leave empty to keep the
        // `labelField` lookup as the rendered label.
        template: {
            _hid: "Field__string.6283793bf9d3d7a91279cbd6",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "template",
            label: "Template",
            description: "Resolve dynamic values from the referenced entity's fields. Leave empty to fall back to Label Field.",
            optional: true,
        },
    },
};

export default DisplayReferenceDefault;