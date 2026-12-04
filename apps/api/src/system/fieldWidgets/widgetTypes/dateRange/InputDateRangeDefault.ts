import type { IFieldWidgetType } from "../../FieldWidgetType.js";

/**
 * @file The default input widget type of a dateRange field. It shows the range as text with a
 * calendar button. The popover edits start, end, all-day and the time zone of the event.
 * minuteStep sets the minutes between two times. withSeconds also edits the seconds, for time
 * tracking to the second. The widget keeps the seconds of a stored value it does not change.
 */

const InputDateRangeDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b05efe76403450778306cc4",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__dateRange",
    name: "default",
    label: "Default",
    description: "Start and end with all-day switch and time zone.",
    configurationSchema: {
        minuteStep: {
            _hid: "Field__number.6b05efe8aa4509389aae8494",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "number",
            name: "minuteStep",
            label: "Minute step",
            description: "Minutes between two times, for example 5, 15 or 30. Empty means every minute.",
            optional: true,
            options: { min: 1, max: 60 },
        },
        withSeconds: {
            _hid: "Field__boolean.6b05f15343ea302a85df42a3",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "boolean",
            name: "withSeconds",
            label: "With seconds",
            description: "Also shows and edits the seconds, for example for time tracking.",
            optional: true,
        },
    },
};

export default InputDateRangeDefault;
