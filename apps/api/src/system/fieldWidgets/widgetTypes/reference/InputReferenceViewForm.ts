import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";
import { referenceLabelOverride } from "../referenceLabelOverride.js";

/**
 * @file The view and form input widget type of a reference: it picks a record through a view and
 * creates or edits it through forms. The label override (`labelTemplate`) names the picked record, a
 * display replaces it.
 */

const InputReferenceViewForm: IFieldWidgetType = {
    _hid: "FieldWidgetType.61eeaa5692274c16cd0d386c",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__reference",
    name: "referenceInputViewForm",
    label: "View & Form",
    description: "Select existing references through a custom view or create a new entry with a custom form",
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        labelTemplate: referenceLabelOverride("Field__string.6b095f099e7e8a4129374bfd"),
        display: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "reference",
            name: "display",
            label: "Display selected Item",
            description: "The display layout to render the selected item in. It overrides the label of the record.",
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
        fillFields: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "fillFields",
            label: "Fill fields from selection",
            description: "Sibling fields to fill from the selected item, one `target=source` pair per line or comma (e.g. `product=product` on a variant picker sets the position's product from the variant). Values the item does not carry are left untouched.",
            optional: true,
        },
    }
};

export default InputReferenceViewForm;