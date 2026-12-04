import type { IField } from "herp-types";
import { describe, expect, it } from "vitest";
import { ValidationError } from "yup";
import { getFieldValidation } from "./SchemaValidator";

/**
 * @file Tests of the form validation of a dateRange field. The rules come from validateDateRange
 * of herp-times: the end must be after the start, the local times need their shape, a given zone
 * must be valid. A missing zone is fine, because the server fills in the tenant zone. An empty
 * value passes an optional field and fails a required one.
 */

const rangeField = (optional: boolean): IField => ({
    _hid: "Field__dateRange.65f000000000000000000030",
    type: "field",
    fieldType: "dateRange",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "range",
    label: "Range",
    optional,
} as IField);

/** The message of the first error, or undefined when the value is valid. */
function errorOf(field: IField, value: unknown): string | undefined {
    try {
        getFieldValidation(field).validateSync(value);
        return undefined;
    } catch (error) {
        if (error instanceof ValidationError) return error.message;
        throw error;
    }
}

describe("getFieldValidation, dateRange", () => {
    it("accepts a timed value with a zone, and the derived parts the server sent", () => {
        const value = {
            startLocal: "2026-11-24T09:00",
            endLocal: "2026-11-24T10:30",
            allDay: false,
            timeZone: "Europe/Berlin",
            start: "2026-11-24T08:00:00.000Z",
            end: "2026-11-24T09:30:00.000Z",
            seriesEnd: "2026-11-24T09:30:00.000Z",
        };
        expect(errorOf(rangeField(false), value)).toBeUndefined();
    });

    it("accepts local times with seconds", () => {
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24T09:00:15", endLocal: "2026-11-24T09:00:45", timeZone: "UTC" })).toBeUndefined();
    });

    it("accepts a timed value without a zone, the server fills in the tenant zone", () => {
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" })).toBeUndefined();
    });

    it("accepts an all-day value", () => {
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24", endLocal: "2026-11-25", allDay: true })).toBeUndefined();
    });

    it("refuses an end before the start with the herp-times message", () => {
        const value = { startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00", timeZone: "Europe/Berlin" };
        expect(errorOf(rangeField(false), value)).toBe("The end must be after the start");
    });

    it("refuses an end equal to the start, timed and all day", () => {
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T09:00", timeZone: "UTC" }))
            .toBe("The end must be after the start");
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24", endLocal: "2026-11-24", allDay: true }))
            .toBe("The end must be after the start");
    });

    it("refuses an invalid zone and a broken local time", () => {
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00", timeZone: "Mars/Base" }))
            .toBe("The time zone is not valid");
        expect(errorOf(rangeField(false), { startLocal: "2026-11-24T9:00", endLocal: "2026-11-24T10:00", timeZone: "UTC" }))
            .toBe("The start is not a valid date or time");
    });

    it("refuses a value that is no object, also on an optional field", () => {
        for (const value of ["2026-11-24T09:00", 5, [{ startLocal: "2026-11-24T09:00" }]]) {
            expect(errorOf(rangeField(true), value)).toBe("The date range is not valid");
        }
    });

    it("refuses an end without a start", () => {
        expect(errorOf(rangeField(true), { endLocal: "2026-11-24T10:00", timeZone: "UTC" })).toBe("The start is required");
    });

    it("lets an empty value pass an optional field", () => {
        for (const value of [undefined, null, {}, { startLocal: "", endLocal: "" }, { allDay: false, timeZone: "UTC" }]) {
            expect(errorOf(rangeField(true), value)).toBeUndefined();
        }
    });

    it("refuses an empty value on a required field", () => {
        for (const value of [undefined, null, {}, { startLocal: null, endLocal: null }, { allDay: true }]) {
            expect(errorOf(rangeField(false), value)).toBe("This field is required");
        }
    });

    it("validates the items of a list of date ranges", () => {
        const list = {
            _hid: "Field__multiple.65f000000000000000000031",
            type: "field",
            fieldType: "multiple",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            name: "ranges",
            label: "Ranges",
            optional: true,
            items: rangeField(false),
        } as IField;
        expect(errorOf(list, [{ startLocal: "2026-11-24T09:00", endLocal: "2026-11-24T10:00" }])).toBeUndefined();
        expect(errorOf(list, [{ startLocal: "2026-11-24T10:00", endLocal: "2026-11-24T09:00" }])).toBe("The end must be after the start");
    });
});
