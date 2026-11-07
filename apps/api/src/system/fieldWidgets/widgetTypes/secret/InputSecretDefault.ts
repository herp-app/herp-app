import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file The default input widget type of a secret field: shows whether a value is stored and sets,
 * replaces or clears it, never showing the value.
 */

const InputSecretDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6aeb3b4f5af8b14516276327",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__secret",
    name: "secretDefault",
    label: "Secret Default",
};

export default InputSecretDefault;
