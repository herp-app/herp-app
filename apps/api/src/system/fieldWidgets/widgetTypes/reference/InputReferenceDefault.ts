import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The default input widget type of a reference: a select box over the referenceable records. The
 * label override (`labelTemplate`) names the offered and the picked records, and its pills decide the
 * fields the search looks at.
 */

const InputReferenceDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.627cb10a2f2a48156ea2b8ef",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__reference",
    name: "referenceInputDefault",
    label: "Reference Select Box",
    configurationSchema: {
        labelTemplate: referenceLabelOverride("Field__string.6b095f09923a5044b9ee9f26"),
        localFilter: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "filter",
            name: "localFilter",
            label: "Local Filter",
            description: "Show only options passing this filter. An \"show all\" button still exposes all options.",
            optional: true,
        },
    },
};

export default InputReferenceDefault;