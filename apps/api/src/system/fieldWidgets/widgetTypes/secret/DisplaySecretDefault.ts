import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The default display widget type of a secret field: shows whether a value is stored.
 */

const DisplaySecretDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6aeb3b50bbc06c0cc3d3de9d",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__secret",
    name: "secretDefaultDisplay",
    label: "Secret Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
    },
};

export default DisplaySecretDefault;
