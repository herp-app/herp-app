import type { IField } from "herp-types";
import { describe, it, expect } from "vitest";
import getFieldDataEmpty from "./fieldsEmptyData";

/**
 * @file Specs for the type-default shapes of new fields (`getFieldDataEmpty`), incl. the
 * `referenceMultiple` whose empty `references` means a record of any content entity, and the
 * `dateRange` that starts optional, without a default value and without unique.
 */

describe("getFieldDataEmpty", () => {

    const bundle = "Bundle.test";

    describe("common properties", () => {
        const types = ["string", "date", "number", "boolean", "serial", "password"] as const;

        types.forEach(fieldType => {
            it(`should create a "${fieldType}" field with correct common properties`, () => {
                const field = getFieldDataEmpty(fieldType, bundle);
                expect(field.fieldType).toBe(fieldType);
                expect(field.bundle).toBe(bundle);
                expect(field.label).toBe("New Field");
                expect(field.name).toBe("newField");
                expect(field.type).toBe("field");
                expect(field.optional).toBe(false);
                expect(field._hid).toBeDefined();
            });
        });
    });

    describe("document field", () => {
        it("should have fields property", () => {
            const field = getFieldDataEmpty("document", bundle);
            expect(field.fieldType).toBe("document");
            expect(field.fields).toEqual({});
            expect(field.label).toBe("New Field Document");
        });
    });

    describe("block field", () => {
        it("should have fields property", () => {
            const field = getFieldDataEmpty("block", bundle);
            expect(field.fieldType).toBe("block");
            expect(field.fields).toEqual({});
            expect(field.label).toBe("New Field Block");
        });
    });

    describe("multiple field", () => {
        it("should have items property with string sub-field", () => {
            const field = getFieldDataEmpty("multiple", bundle);
            expect(field.fieldType).toBe("multiple");
            const items = field.items as IField;
            expect(items).toBeDefined();
            expect(items.fieldType).toBe("string");
            expect(items.bundle).toBe(bundle);
        });
    });

    describe("enumeration field", () => {
        it("should have empty items object", () => {
            const field = getFieldDataEmpty("enumeration", bundle);
            expect(field.fieldType).toBe("enumeration");
            expect(field.items).toEqual({});
            expect(field.label).toBe("New Field Enumeration");
        });
    });

    describe("reference field", () => {
        it("should have reference property with empty type", () => {
            const field = getFieldDataEmpty("reference", bundle);
            expect(field.fieldType).toBe("reference");
            expect(field.reference).toEqual({ type: "" });
            expect(field.label).toBe("New Field Reference");
        });
    });

    describe("referenceMultiple field", () => {
        it("starts without allowed entities, i.e. a link to a record of any content entity", () => {
            const field = getFieldDataEmpty("referenceMultiple", bundle);
            expect(field).toBeDefined();
            expect(field.fieldType).toBe("referenceMultiple");
            expect(field.bundle).toBe(bundle);
            expect(field.type).toBe("field");
            expect(field.references).toEqual([]);
            expect(field.label).toBe("New Link");
            expect(field.name).toBe("newFieldLink");
            expect(field._hid).toBeDefined();
        });
    });

    describe("dateRange field", () => {
        it("starts optional, without a default value and without unique", () => {
            const field = getFieldDataEmpty("dateRange", bundle);
            expect(field).toBeDefined();
            expect(field.fieldType).toBe("dateRange");
            expect(field.bundle).toBe(bundle);
            expect(field.type).toBe("field");
            expect(field.label).toBe("New Date Range");
            expect(field.name).toBe("newFieldDateRange");
            expect(field.optional).toBe(true);
            expect(String(field._hid)).toMatch(/dateRange/);
            // The api refuses both for a dateRange
            expect(field).not.toHaveProperty("defaultValue");
            expect(field).not.toHaveProperty("unique");
        });
    });
});
