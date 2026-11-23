import type { IField } from "herp-types";
import { toStringUnits } from "./number/FieldNumberUnits";
import { getHid } from "../../../utils/helper";
import { stringifyKeyValueMap } from "./keyValue/keyValueModel";

export type toStringConversion = (
    value: unknown,
    field: IField,
    dependencies: {
        widgets: { [key: string]: unknown },
        /** Translates unit symbols ("pc" → "Stk"); without it they stay as stored. */
        t?: (key: string) => string,
    }
) => string;

// Register all default functions for each field type
const conversionByFieldType: {[key: string]: toStringConversion} = {
    dateOnly: (value) => {
        if (typeof value !== "string" || !value) return "";
        const [year, month, day] = value.split("-").map(Number);
        if (!year || !month || !day) return value;
        return new Intl.DateTimeFormat(navigator.language, { dateStyle: "medium" }).format(new Date(year, month - 1, day));
    },
    percentage: (value) => {
        if (value === null || value === undefined) return "";
        return new Intl.NumberFormat(navigator.language, { style: "percent", maximumFractionDigits: 4 }).format(value as number);
    },
    measure: (value, field, dependencies) => {
        const measure = value as { amount?: number; unit?: string } | null | undefined;
        if (!measure || measure.amount === undefined || measure.amount === null) return "";
        const unitField = (field as { fields?: { unit?: { itemsMeta?: { [key: string]: { symbol?: unknown } } } } }).fields?.unit;
        const symbol = measure.unit ? unitField?.itemsMeta?.[measure.unit]?.symbol : undefined;
        const shown = typeof symbol === "string" ? (dependencies.t ? dependencies.t(symbol) : symbol) : measure.unit ?? "";
        return `${measure.amount} ${shown}`.trim();
    },
    keyValue: (value) => stringifyKeyValueMap(value),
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
    if (conversionByFieldType.hasOwnProperty(field.fieldType)) {
        return conversionByFieldType[field.fieldType](value, field, dependencies);
    }

    // In case of no match => just give back the given value
    return String(value);
}

export default toStringifiedValue;