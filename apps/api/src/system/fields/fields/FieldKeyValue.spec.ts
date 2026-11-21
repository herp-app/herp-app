import { jest } from '@jest/globals';
import { ValidationMode } from "../../schemas/ISchema.js";
import type { IFieldKeyValue } from "./FieldKeyValue.js";

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../../utils/idProvider/IdProvider', () => {
    return {
        default:  jest.fn().mockImplementation(() => {
            return {
                toString: () => {
                    return 'Document.60225da27a5b7d4bff0bf776';
                },
            };
        }),
    };

});

// Dynamic imports of modules that depend on IdProvider
const FieldIndex = await import("./index.js");
const { default: FieldService } = await import("../FieldService.js");
const { default: FieldDocument } = await import("./FieldDocument.js");
const { default: FieldKeyValue } = await import("./FieldKeyValue.js");
const { default: FieldString } = await import("./FieldString.js");

/**
 * @file Spec of the keyValue field: entries, defaults, protections, forbidden parts and min/max.
 * Validate never changes the object it gets, so one input used for two records keeps each
 * record's own entries. Required and min count the entries left after the null entries are
 * dropped, and `{}` counts as no value (isEmptyValue).
 */

describe("FieldKeyValue Tests", () => {

    FieldIndex; // Needs FieldIndex to preload all fields because FieldKeyValue is special and needs all other fields.

    const fieldConfiguration: IFieldKeyValue = {
        type: "field",
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "keyValue",
        label: "Tags",
        description: "tagging this document",
        optional: false,
        items: "Field__string.603fa96c6b1f762929c58e60",
    };

    const fieldMock = jest.spyOn(FieldService.getInstance(), "getFieldById");
    fieldMock.mockImplementation(() => {
        return new FieldString({
            type: "field",
            name: "test",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: "Tag",
        });
    });

    it("should validate data", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.create}, {
            hello: "hello",
            world: "world",
        });

        expect(valid).toStrictEqual({hello: "hello", world: "world"});
    });

    it("should not load invalid field configuration", async () => {
        expect(() => {
            new FieldKeyValue({
                ...fieldConfiguration,
                // @ts-expect-error
                items: {
                    wrong: "string",
                }
            });
        }).toThrow();
    });

    it("should validate optional empty data", async () => {
        const field = new FieldKeyValue({
            ...fieldConfiguration,
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toEqual({});
    });


    it("required field should be optional on update", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, {hello: "hello", world: "world"});

        expect(valid).toStrictEqual({hello: "hello", world: "world"});
    });

    it("should set default value", async () => {
        const field = new FieldKeyValue({
            ...fieldConfiguration,
            optional: true,
            defaultValue: {hello: "hello", world: "world"}
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toStrictEqual({hello: "hello", world: "world"});
    });

    it("should throw error on invalid data", async () => {
        const field = new FieldKeyValue(fieldConfiguration);

        const data = "my Text";

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error on invalid data inside an array", async () => {
        const field = new FieldKeyValue(fieldConfiguration);

        const data = ["my Text", false];

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error on empty value", async () => {
        const field = new FieldKeyValue(fieldConfiguration);

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it("should protect the complete field", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const value1 = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: "garden"}, {where: "home", exactly: "garage"});
        expect(value1).toEqual({where: "home", exactly: "garden"});

        const protectedField = field.protect();
        const value2 = protectedField.validate({validationMode: ValidationMode.update}, {where: "home", exactly: "yard"}, {where: "home", exactly: "garden"});
        expect(value2).toEqual({where: "home", exactly: "garden"});
    });


    it("should protect partial values of the field", async () => {
        const field = new FieldKeyValue(fieldConfiguration).protect("where");
        const value = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: "garage"}, {where: "homie", exactly: "garage"});
        expect(value).toEqual({where: "homie", exactly: "garage"});
    });

    it("should add values", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const value = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: "garage"}, {place: "town"});
        expect(value).toEqual({where: "home", exactly: "garage", place: "town"});
    });


    it("should only update first elements and should keep older beyond", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const value = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: "garage"}, {where: "homie", exactly: "yard", place: "town"});
        expect(value).toEqual({where: "home", exactly: "garage", place: "town"});
    });


    it("should remove a element in the middle", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        const value = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: null, place: "town"}, {where: "home", exactly: "garage", place: "town"});
        expect(value).toEqual({where: "home", place: "town"});
    });


    it("should not remove a protected field", async () => {
        const field = new FieldKeyValue(fieldConfiguration).protect("exactly");
        const value = field.validate({validationMode: ValidationMode.update}, {where: "home", exactly: null, place: "town"}, {where: "home", exactly: "garage", place: "town"});
        expect(value).toEqual({where: "home", exactly: "garage", place: "town"});
    });


    it("should protect partial values of the field with sub document items", async () => {
        fieldMock.mockImplementationOnce(() => {
            return new FieldDocument({
                type: "field",
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                label: "Tag",
                fields: {
                    label: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        label: "Label",
                    },
                    highlighted: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "boolean",
                        label: "Highlighted",
                    },
                    featured: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "boolean",
                        label: "Featured",
                    },
                }
            });
        });

        const field = new FieldKeyValue({
            ...fieldConfiguration,
            items:  "Field__document.603fa96c6b1f762929c58e60",
        })
            .protect("first")
            .protect("second.highlighted")
            .protect("third.label")
            .protect("third.highlighted");

        const value = field.validate({validationMode: ValidationMode.update},
            {
                first: {label: "homie", highlighted: true, featured: false},
                second: {label: "garden", highlighted: true, featured: true},
                third: {label: "yard", highlighted: false, featured: true},
                fourth: {label: "boat", highlighted: true, featured: true},
            }, {
                first: {label: "home", highlighted: false, featured: false},
                second: {label: "gardens", highlighted: false, featured: false},
                third: {label: "garage", highlighted: true, featured: false},
            });

        expect(value).toEqual({
            first: {label: "home", highlighted: false, featured: false },
            second: {label: "garden", highlighted: false, featured: true },
            third: {label: "garage", highlighted: true, featured: true },
            fourth: {label: "boat", highlighted: true, featured: true },
        });
    });


    it("should take initial value of a protected field", async () => {
        const field = new FieldKeyValue(fieldConfiguration).protect();
        const value = field.validate({validationMode: ValidationMode.create}, {first: "label1", second: "tag2"});
        expect(value).toEqual({first: "label1", second: "tag2"});
    });



    it("should validate forbidden field as undefined", async () => {
        const field = new FieldKeyValue({
            ...fieldConfiguration,
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, {first: "label1", second: "tag2"});

        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldKeyValue(fieldConfiguration);
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, {first: "label1", second: "tag2"}, {first: "label", second: "tag"});

        expect(valid).toEqual({first: "label", second: "tag"});
    });


    it("should validate forbidden subfield as undefined", async () => {
        fieldMock.mockImplementationOnce(() => {
            return new FieldDocument({
                type: "field",
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                label: "Tag",
                fields: {
                    label: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "string",
                        label: "Label",
                    },
                    highlighted: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "boolean",
                        label: "Highlighted",
                    },
                    featured: {
                        type: "field",
                        name: "test",
                        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                        fieldType: "boolean",
                        label: "Featured",
                    },
                }
            });
        });

        const field = new FieldKeyValue({
            ...fieldConfiguration,
            items: "Field__document.603fa96c6b1f762929c58e60",
        });
        field.forbid("label");

        const valid = field.validate({validationMode: ValidationMode.create}, {
            first: {label: "homie", highlighted: true, featured: false},
            second: {label: "homie2", highlighted: false, featured: false},
        });

        expect(valid).toEqual({
            first: {highlighted: true, featured: false},
            second: {highlighted: false, featured: false},
        });
    });

    describe("the object the caller passes in", () => {

        it("is not changed by a create", async () => {
            fieldMock.mockImplementationOnce(() => {
                return new FieldDocument({
                    type: "field",
                    name: "test",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "document",
                    label: "Tag",
                    fields: {
                        label: { type: "field", name: "label", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Label" },
                        featured: { type: "field", name: "featured", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Featured" },
                    },
                });
            });
            const field = new FieldKeyValue({ ...fieldConfiguration, items: "Field__document.603fa96c6b1f762929c58e60" });
            field.forbid("label");
            const input = { first: { label: "homie", featured: true } };

            const valid = field.validate({validationMode: ValidationMode.create}, input);

            expect(valid).toEqual({ first: { featured: true } });
            expect(input).toEqual({ first: { label: "homie", featured: true } });
        });

        it("is not changed by an update", async () => {
            const field = new FieldKeyValue(fieldConfiguration);
            const input = { where: "home" };

            const valid = field.validate({validationMode: ValidationMode.update}, input, { place: "town" });

            expect(valid).toEqual({ where: "home", place: "town" });
            expect(input).toEqual({ where: "home" });
        });

        it("keeps each record's own entries when two updates use the same input", async () => {
            const field = new FieldKeyValue(fieldConfiguration);
            const operand = { color: "red" };

            const first = field.validate({validationMode: ValidationMode.update}, operand, { a: "1", token: "secret-of-one" });
            const second = field.validate({validationMode: ValidationMode.update}, operand, { b: "2" });

            expect(first).toEqual({ a: "1", token: "secret-of-one", color: "red" });
            expect(second).toEqual({ b: "2", color: "red" });
            expect(operand).toEqual({ color: "red" });
        });
    });

    describe("required and min count the entries that are left", () => {

        /** Entries may be null here: a null entry is dropped, it is no error of the entry. */
        const withOptionalEntries = (): void => {
            fieldMock.mockImplementationOnce(() => new FieldString({
                type: "field",
                name: "test",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "string",
                label: "Tag",
                optional: true,
            }));
        };

        it("refuses a create of a required keyValue with only null entries", async () => {
            withOptionalEntries();
            const field = new FieldKeyValue(fieldConfiguration);

            expect(() => field.validate({validationMode: ValidationMode.create}, { k: null })).toThrow("at least 1 key");
        });

        it("gives an empty map for an optional keyValue with only null entries", async () => {
            withOptionalEntries();
            const field = new FieldKeyValue({ ...fieldConfiguration, optional: true });

            expect(field.validate({validationMode: ValidationMode.create}, { k: null })).toEqual({});
        });

        it("checks min against the map after the update", async () => {
            const field = new FieldKeyValue({ ...fieldConfiguration, options: { _hid: "", min: 2 } });
            const stored = { a: "1", b: "2", c: "3" };

            expect(field.validate({validationMode: ValidationMode.update}, { d: "4" }, stored)).toEqual({ a: "1", b: "2", c: "3", d: "4" });
            expect(() => field.validate({validationMode: ValidationMode.update}, { a: null, b: null }, stored)).toThrow("at least 2 keys");
        });

        it("counts an empty map as no value", async () => {
            const field = new FieldKeyValue(fieldConfiguration);

            expect(field.isEmptyValue({})).toBe(true);
            expect(field.isEmptyValue(undefined)).toBe(true);
            expect(field.isEmptyValue({ a: "1" })).toBe(false);
        });
    });

    it("should validate options min/max data", async () => {
        const field = new FieldKeyValue({
            ...fieldConfiguration,
            options: {
                _hid: "",
                max: 5,
                min: 2,
            }
        });
        const valid = field.validate({validationMode: ValidationMode.create}, {hello: "hello", world: "world"});
        expect(valid).toStrictEqual({hello: "hello", world: "world"});

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, {hello: "hello"});
        }).toThrow();

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, {first: "1", second: "2", third: "3", fourth: "4", fifth: "5", sixth: "6"});
        }).toThrow();
    });

});
