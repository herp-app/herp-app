import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const InputReferenceMultipleViewForm: IFieldWidgetType = {
    _hid: "FieldWidgetType.63f32c2196873b87f976b832",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__reference",
    name: "referenceMultipleInputViewForm",
    label: "Multiple View & Form",
    description: "Select existing references through a custom view or create a new entry with a custom form",
    multiple: true,
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        labelField: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "labelField",
            label: "Label Field",
            description: "The key of the field that should be used as label. To combine multiple fields use dot notation and comma as a separator",
            optional: true,
        },
        display: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "display",
            label: "Display selected Item",
            description: "The display layout to render the selected item in. This will override the Label Field",
            reference: {
                type: "Display",
            },
            optional: true,
        },
        selectView: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "view",
            label: "View",
            description: "The view that should be used to enable selection of existing reference. If this has no reference then selecting existing entries is not possible",
            reference: {
                type: "View",
            },
            optional: true,
        },
        createForm: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form that should be used to create new reference. If this has no reference then adding new entries is not possible",
            reference: {
                type: "Form",
            },
            optional: true,
        },
        editForm: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "form",
            label: "Form",
            description: "The form that should be used to edit the reference. If this has no reference then editing selected entry is not possible",
            reference: {
                type: "Form",
            },
            optional: true,
        },
    }
};

export default InputReferenceMultipleViewForm;