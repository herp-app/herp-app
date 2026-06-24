import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayReferenceUsers: IFieldWidgetType = {
    _hid: "FieldWidgetType.627a29a49352b91ce12e6258",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__reference",
    name: "referenceUsersDisplay",
    label: "Reference Users Display",
    multiple: true,
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
        maxAvatars: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "maxAvatars",
            label: "Maximum Avatars",
            description: "More then the maximum will be cut",
            optional: true,
        }
    },
};

export default DisplayReferenceUsers;