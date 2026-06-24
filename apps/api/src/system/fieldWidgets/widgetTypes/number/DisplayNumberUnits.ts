import type { IFieldWidgetType } from "../../FieldWidgetType.js";
import widgetPreset from "../widgetPresets.js";

const DisplayNumberUnits: IFieldWidgetType = {
    _hid: "FieldWidgetType.630c8446166a5cab617b5278",
    type: "fieldWidgetType",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    widgetType: "display",
    forFieldsOf: "Field__number",
    name: "units",
    label: "Units",
    configurationSchema: {
        displayLabel: widgetPreset.displayLabel,
        displayBox: widgetPreset.displayBox,
        variant: widgetPreset.displayVariant,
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
    }
};

export default DisplayNumberUnits;