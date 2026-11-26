import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

/**
 * @file The default display widget type of a dateRange field. Without a format it shows the range
 * in the range format of the locale, which shortens a range inside one day. With a format it shows
 * both ends in that format. An all-day range shows its last day inclusive.
 */

const DisplayDateRangeDefault: IFieldWidgetType = {
    _hid: "FieldWidgetType.6b05efe89944e82d4a1ed08f",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__dateRange",
    name: "default",
    label: "Default",
    description: "Start and end as one range, the time zone of the event in a tooltip.",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        format: {
            _hid: "Field__string.6b05efe8b52f09a269837786",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "format",
            label: "Format",
            description: "date-fns format for start and end, e.g. dd.MM.yyyy HH:mm. Empty = the range format of the locale.",
            optional: true,
        },
    },
};

export default DisplayDateRangeDefault;
