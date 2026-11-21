import type { IField } from "herp-types";
import { describe, expect, it } from "vitest";
import { getFieldValidation } from "./SchemaValidator";

/**
 * @file Tests of the form validation for the string formats: a color field accepts only the
 * colors a chip can show (`isColorValue`), an older MUI color name too because the core stores it as
 * its herp-ui colour, and empty stays allowed on an optional field.
 */

const colorField = {
    _hid: "Field__string.65f000000000000000000020",
    type: "field",
    fieldType: "string",
    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
    name: "color",
    label: "Color",
    optional: true,
    options: { format: "color" },
} as IField;

describe("getFieldValidation, color format", () => {
    it("accepts #rrggbb, the herp-ui colours, the semantic names, an older MUI name and empty", () => {
        const schema = getFieldValidation(colorField);
        for (const color of ["#1a2B3c", "primary", "secondary", "teal", "info", "error", "blueGrey", "", null, undefined]) {
            expect(schema.isValidSync(color)).toBe(true);
        }
    });

    it("refuses anything else", () => {
        const schema = getFieldValidation(colorField);
        for (const color of ["#fff", "crimson", "constructor", "#000;}body{display:none"]) {
            expect(schema.isValidSync(color)).toBe(false);
        }
    });
});
