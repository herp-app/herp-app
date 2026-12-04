import type { IField } from "herp-types";
import { toStringUnits } from "./number/FieldNumberUnits";
import { getHid } from "../../../utils/helper";
import { stringifyKeyValueMap } from "./keyValue/keyValueModel";
import { dateRangeText } from "./dateRange/dateRangeText";

/**
 * @file Turns a field value into plain text, by its widget type or its field type. Used where a
 * value shows inside a text line, like the subfields of a document. A date range shows in the
 * given display zone, else in the zone of its event. A date shows in the given locale, else in the
 * browser language. hasStringConversion tells if an object value
 * (date range, measure, key value) has a text.
 */

export type toStringConversion = (
    value: unknown,
    field: IField,
    dependencies: {
        widgets: { [key: string]: unknown },
        /** Translates unit symbols ("pc" → "Stk"); without it they stay as stored. */
        t?: (key: string) => string,
        /** The display zone of a date or time; without it a date range shows in its own zone. */
        timeZone?: string,
        /** The locale of a date or a date range, like the date widgets use; without it the browser language. */
        locale?: string,
    }
) => string;

// Register all default functions for each field type
const conversionByFieldType: {[key: string]: toStringConversion} = {
    dateOnly: (value, _field, dependencies) => {
        if (typeof value !== "string" || !value) return "";
        const [year, month, day] = value.split("-").map(Number);
        if (!year || !month || !day) return value;
        return new Intl.DateTimeFormat(dependencies.locale ?? navigator.language, { dateStyle: "medium" }).format(new Date(year, month - 1, day));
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
    dateRange: (value, _field, dependencies) => {
        const ownZone = (value as { timeZone?: unknown } | null | undefined)?.timeZone;
        const displayZone = dependencies.timeZone ?? (typeof ownZone === "string" && ownZone ? ownZone : "UTC");
        return dateRangeText(value, { displayZone, locale: dependencies.locale ?? navigator.language });
    },
}

// Register all toStringConversion functions for each widgetType
const conversionByWidgetId: {[key: string]: toStringConversion} = {
    // Number
    "FieldWidget.630c8480a96db4c7650bcce6": toStringUnits,
}


/**
 * True when the field has its own text conversion, by its widget or its field type. Callers use it
 * before they turn an object value into text, because the fallback would give "[object Object]".
 */
export function hasStringConversion(field: IField): boolean {
    if (field.defaultDisplayWidget && conversionByWidgetId.hasOwnProperty(getHid(field.defaultDisplayWidget))) return true;
    return conversionByFieldType.hasOwnProperty(field.fieldType);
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