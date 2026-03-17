import type { IFieldWidgetType } from "../../FieldWidgetType.js";

const InputNumberUnits: IFieldWidgetType = {
    _hid: "FieldWidgetType.621cf7c83fc2e63cc4912669",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "input",
    forFieldsOf: "Field__number",
    name: "units",
    label: "Units",
    description: "Handle multiple units and transform them between each.",
    configurationSchema: {
        default: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            name: "defaultUnit",
            label: "Default Unit",
        },
        units: {
            type: "field",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "multiple",
            name: "units",
            label: "Units",
            items: {
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                name: "units",
                label: "Units",
                fields: {
                    label: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "unitLabel",
                        label: "Unit Label",
                    },
                    fromDefault: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "fromDefault",
                        label: "From Default",
                        description: "Math expression to translate the unit from the default units value",
                    },
                    toDefault: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        name: "toDefault",
                        label: "To Default",
                        description: "Math expression to translate the input value to the default units value",
                    },
                    decimalPlaces: {
                        type: "field",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "number",
                        name: "decimalPlaces",
                        label: "Decimal places",
                        description: "Number of places to show when the number is decimal",
                        optional: true,
                        defaultValue: 2,
                    },
                }
            }
        },
    },
    exampleConfiguration: {
        default: "kg",
        units: [
            { _hid: "", label: "kg", fromDefault: "x", toDefault: "x", decimalPlaces: 2 },
            { _hid: "", label: "g", fromDefault: "x * 1000", toDefault: "x / 1000", decimalPlaces: 0 },
            { _hid: "", label: "lb", fromDefault: "x * 2.20462", toDefault: "x / 2.20462", decimalPlaces: 2 },
        ],
    },
};

export default InputNumberUnits;