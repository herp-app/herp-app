import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The built-in input widget type of a backwards reference: the list of referencing records,
 * which can select, create and edit them. The list always sits in a fieldset with the field's label
 * (hidden with `hideLabel`); each record shows as a plain row or as a card.
 */

const InputReferenceBackwardsDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.62bab7138aa7ae27d6c61e85",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__referenceBackwards",
    name: "referenceBackwardsInputDefault",
    label: "Reference Select Box",
    multiple: true,
    configurationSchema: {
        hideLabel: widgetPreset.hideLabel,
        itemDesign: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "itemDesign",
            label: "Item design",
            description: "How each referenced record is shown: as a plain row (default) or as a card.",
            items: { plain: "Plain rows", card: "Cards" },
            optional: true,
        },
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
            description: "The form that should be used to edit a reference.",
            reference: {
                type: "Form",
            },
            optional: true,
        },
        createDefaults: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "keyValue",
            name: "createDefaults",
            label: "Create Defaults",
            description: "Seed values for the create form. Keys are field names of the referenced entity; values may use expressions resolved in the hosting form's scope, e.g. {{context(formValues:/product)}}. The backwards reference field itself is always seeded with the hosting record.",
            optional: true,
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                name: "value",
                label: "Value",
            },
        },
    },
};

export default InputReferenceBackwardsDefault;