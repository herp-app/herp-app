import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file The "Tags" input widget type of a multiple enumeration: the chosen values as chips in the
 * colour and with the icon of their item. The colour comes from the field's items (the widget no
 * longer holds a key → colour map).
 */

const InputEnumerationMultipleTags: IFieldWidgetType = {
    _hid: "FieldWidgetType.61ee701cab7c017edfedf4b3",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__enumeration",
    name: "tagsInput",
    label: "Tags",
    multiple: true,
    configurationSchema: {
    }
};

export default InputEnumerationMultipleTags;