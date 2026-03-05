import { describe, it, expect } from "vitest";
import getFieldDataEmpty from "./fieldsEmptyData";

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
            expect((field as any).fields).toEqual({});
            expect(field.label).toBe("New Field Document");
        });
    });

    describe("block field", () => {
        it("should have fields property", () => {
            const field = getFieldDataEmpty("block", bundle);
            expect(field.fieldType).toBe("block");
            expect((field as any).fields).toEqual({});
            expect(field.label).toBe("New Field Document");
        });
    });

    describe("multiple field", () => {
        it("should have items property with string sub-field", () => {
            const field = getFieldDataEmpty("multiple", bundle);
            expect(field.fieldType).toBe("multiple");
            const items = (field as any).items;
            expect(items).toBeDefined();
            expect(items.fieldType).toBe("string");
            expect(items.bundle).toBe(bundle);
        });
    });

    describe("enumeration field", () => {
        it("should have empty items object", () => {
            const field = getFieldDataEmpty("enumeration", bundle);
            expect(field.fieldType).toBe("enumeration");
            expect((field as any).items).toEqual({});
            expect(field.label).toBe("New Field Enumeration");
        });
    });

    describe("reference field", () => {
        it("should have reference property with empty type", () => {
            const field = getFieldDataEmpty("reference", bundle);
            expect(field.fieldType).toBe("reference");
            expect((field as any).reference).toEqual({ type: "" });
            expect(field.label).toBe("New Field Reference");
        });
    });
});
