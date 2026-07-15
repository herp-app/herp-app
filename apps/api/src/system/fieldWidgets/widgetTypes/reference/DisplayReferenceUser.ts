import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayReferenceUser: IFieldWidgetType = {
    _hid: "FieldWidgetType.627a2496d4c92b2920742dec",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__reference",
    name: "referenceUserDisplay",
    label: "Reference User Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        hideUserName: {
            ...widgetPreset.hideLabel,
            name: "hideUserName",
            label: "Hide user name (show only the avatar)",
        },
    },
};

export default DisplayReferenceUser;