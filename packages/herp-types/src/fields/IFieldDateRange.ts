import type { IField, IFieldOptions } from "../IFields.js";

/**
 * @file The `dateRange` field type: a time span stored as local time plus zone, close to iCal.
 * The local times and the zone are the truth. The server derives `start`, `end` and `seriesEnd`
 * from them for index, sort and window queries, and it never trusts derived values it gets.
 * A value has no recurrence yet, so `rrule`, `exdate`, `rdate` and `overrides` are not part of it.
 */

/**
 * The stored value of a `dateRange` field.
 *
 * - Timed: `startLocal`/`endLocal` look like `"2026-11-24T09:00"`, seconds are optional
 *   (`"2026-11-24T09:00:15"`). `timeZone` is an IANA zone. When it is missing on a write, the
 *   field takes the zone of the tenant.
 * - All-day: `allDay: true` and the local times are days (`"2026-11-24"`). `endLocal` is the day
 *   after the last day (exclusive, like iCal). There is no zone, the days float.
 */
export interface IDateRangeValue {
    /** DTSTART in local time. */
    startLocal: string;
    /** DTEND in local time, exclusive. */
    endLocal: string;
    /** VALUE=DATE. Only stored when true. */
    allDay?: boolean;
    /** TZID. Only for timed values. */
    timeZone?: string;
    /** Derived by the server: the moment of `startLocal`. ISO text on the wire, a Date in the db. */
    start?: string;
    /** Derived by the server: the moment of `endLocal`. ISO text on the wire, a Date in the db. */
    end?: string;
    /** Derived by the server: the end of the last occurrence. Without recurrence it is `end`. */
    seriesEnd?: string;
}

export interface IFieldDateRange extends IField<IFieldOptions> {
    fieldType: "dateRange";
}
