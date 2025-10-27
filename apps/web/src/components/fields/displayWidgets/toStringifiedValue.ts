import type IAppState from "../../../app/IApp";
import type { IField } from "herp-types";
import { toStringUnits } from "./number/FieldNumberUnits";
import { getHid } from "../../../utils/helper";

export type toStringConversion = (
    value: unknown, 
    field: IField, 
    dependencies: {
        appState: IAppState,
    }
) => string;

// Register all default functions for each field type
const conversionByFieldType: {[key: string]: toStringConversion} = {

}

// Register all toStringConversion functions for each widgetType
const conversionByWidgetId: {[key: string]: toStringConversion} = {
    // Number
    "FieldWidget.630c8480a96db4c7650bcce6": toStringUnits,
}


/**
 * This transforms a value of a widget into a just string based value. Each field should have its own function for this task.
 * This function is widely used in the system.
 * @param value 
 * @param field 
 * @returns 
 */
 const toStringifiedValue:toStringConversion = function (value, field, dependencies) {

    // Widget IDs has first priority
    if (field.defaultDisplayWidget) {
        const widgetHid = getHid(field.defaultDisplayWidget);
        if (conversionByWidgetId.hasOwnProperty(widgetHid)) {
            return conversionByWidgetId[widgetHid](value, field, dependencies);
        }
    }

    // Then global conversion functions of a field type
    if (conversionByFieldType.hasOwnProperty(field.type)) {
        return conversionByFieldType[field.type](value, field, dependencies);
    }

    // In case of no match => just give back the given value
    return String(value);
}

export default toStringifiedValue;