import type { IField, IFieldOptions } from "../IFields.js";

/**
 * A calendar date WITHOUT time or timezone, stored as `"YYYY-MM-DD"`.
 * Delivery dates, deadlines and similar day-precision values must not shift
 * across timezones the way instant-typed `date` values do. The string form is
 * lexicographically sortable and comparable in MongoDB and mingo.
 */
export interface IFieldDateOnly extends IField<IFieldOptions> {
    fieldType: "dateOnly";
    defaultValue?: string;
}
