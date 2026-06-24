import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * Backwards-reference variant of the "Display Content" widget: renders the
 * back-referenced content with a chosen Display (pre-filtered to the field's
 * target entity). Same component as the forward FieldReferenceContent — only
 * the host field type differs.
 */
const DisplayReferenceBackwardsContent: IFieldWidgetType = {
    _hid: "FieldWidgetType.6a0000000000000000000083",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__referenceBackwards",
    name: "referenceBackwardsContentDisplay",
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
                // Restrict the picker to Displays of the field's target entity
                // (`reference.type` is a `Content__<bundle>__<entity>` string).
                filter: '{"entity.contentType": {"$eq": "{{context(formValues:/reference/type)}}"}}',
            },
            optional: true,
        },
    },
};

export default DisplayReferenceBackwardsContent;
