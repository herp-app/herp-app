import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayDateDefault: IFieldWidgetType = {
    // Was colliding with DisplayBooleanDefault's hid (6283ac55c90b46975df3c679);
    // given its own so the date default is uniquely identifiable + configurable.
    _hid: "FieldWidgetType.6a0000000000000000000090",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__date",
    name: "dateDefaultDisplay",
    label: "Date Default Display",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        variant: widgetPreset.displayVariant,
        format: {
            _hid: "Field__string.6a0000000000000000000089",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "format",
            label: "Format",
            description: "date-fns format, e.g. dd.MM.yyyy · yyyy-MM-dd HH:mm · HH:mm. Empty = dd.MM.yyyy HH:mm.",
            optional: true,
        },
        // The widget shows either form and a click swaps them (remembered per widget);
        // this is what shows first.
        defaultMode: {
            _hid: "Field__enumeration.6aaa69ace86e6167bfa1f3fd",
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "enumeration",
            name: "defaultMode",
            label: "Default display",
            description: "What shows first: the exact date or the relative distance (\"5 minutes ago\"). A click on the date switches to the other form.",
            optional: true,
            items: {
                absolute: "Absolute (default)",
                relative: "Relative",
            },
        },
    },
};

export default DisplayDateDefault;