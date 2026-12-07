import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file The default input widget type of a date field. It picks a day. With withTime it also picks
 * the time of day, in the display zone of the person, and minuteStep sets the minutes between two
 * times. A search form always picks a day only.
 */

const InputDateDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6283acbbba9361e0e926aec4",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__date",
    name: "dateDefault",
    label: "date Default",
    configurationSchema: {
        withTime: {
            _hid: "Field__boolean.6b05a60d3d5b4cb9f962e3c4",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "withTime",
            label: "With time",
            description: "Also shows and edits the time of day, in the time zone of the person.",
            optional: true,
        },
        minuteStep: {
            _hid: "Field__number.6b05a60e4422acb544d0f73c",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "minuteStep",
            label: "Minute step",
            description: "Minutes between two times, for example 5, 15 or 30. Empty means every minute.",
            optional: true,
            options: { min: 1, max: 60 },
        },
    },
};

export default InputDateDefault;
