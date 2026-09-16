import { jest } from '@jest/globals';
import { ValidationMode } from "../../schemas/ISchema.js";
import type { IFieldMultiple } from "./FieldMultiple.js";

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
const { default: HerpId } = await import("../../utils/idProvider/IdProvider.js");
const { default: FieldMultiple } = await import("./FieldMultiple.js");

describe("FieldMultiple Tests", () => {

    FieldIndex; // Needs FieldIndex to preload all fields because FieldMultiple is special and needs all other fields.

    const fieldConfiguration: () => IFieldMultiple = () => ({
        _hid: new HerpId("Field__multiple").toString(),
        type: "field",
        name: "test",
        bundle: "Bundle.60225c7f7b6d3248e45a5f00",
        fieldType: "multiple",
        label: "Tags",
        description: "tagging this document",
        optional: false,
        items: {
            type: "field",
            name: "test",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: "Tag",
        }
    });

    describe("stable item ids", () => {
        const withIds: () => IFieldMultiple = () => ({
            ...fieldConfiguration(),
            options: { stableItemIds: true },
            items: {
                type: "field",
                name: "row",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "document",
                label: "Row",
                fields: {
                    title: { type: "field", name: "title", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Title" },
                    note: { type: "field", name: "note", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Note", optional: true },
                },
            },
        });

        it("mints an id for an item without one and keeps a given one", async () => {
            const field = new FieldMultiple(withIds());
            // The mocked id provider answers one fixed id for every hid it parses or mints, so only
            // the presence is asserted here; the update test below checks that ids are kept.
            const valid = field.validate({ validationMode: ValidationMode.create }, [{ title: "a" }, { _hid: "Item.60225da27a5b7d4bff0bf777", title: "b" }]) as Array<{ _hid: string; title: string }>;
            expect(typeof valid[0]._hid).toBe("string");
            expect(typeof valid[1]._hid).toBe("string");
            expect(valid.map((item) => item.title)).toEqual(["a", "b"]);
        });

        it("pairs an update by id, so a reordered item keeps its own previous values", async () => {
            const field = new FieldMultiple(withIds());
            const before = [
                { _hid: "Item.60225da27a5b7d4bff0bf701", title: "first", note: "n1" },
                { _hid: "Item.60225da27a5b7d4bff0bf702", title: "second", note: "n2" },
            ];
            const valid = field.validate({ validationMode: ValidationMode.update }, [
                { _hid: "Item.60225da27a5b7d4bff0bf702", title: "second*" },
                { _hid: "Item.60225da27a5b7d4bff0bf701", title: "first*" },
            ], before) as Array<{ _hid: string; title: string; note?: string }>;
            expect(valid.map((item) => item._hid)).toEqual(["Item.60225da27a5b7d4bff0bf702", "Item.60225da27a5b7d4bff0bf701"]);
            expect(valid[0].note).toBe("n2");
            expect(valid[1].note).toBe("n1");
        });

        it("a null sent for an item's reference clears it, an omitted one inherits the previous item's (index pairing)", async () => {
            const field = new FieldMultiple({
                ...withIds(),
                options: {},
                items: {
                    type: "field", name: "slot", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document", label: "Slot",
                    fields: {
                        title: { type: "field", name: "title", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Title" },
                        widget: { type: "field", name: "widget", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "reference", label: "Widget", optional: true, reference: { type: "FieldWidget" } },
                    },
                },
            });
            const before = [{ title: "price", widget: "FieldWidget.60225da27a5b7d4bff0bf701" }, { title: "qty" }];
            // Reordered: the former second item now sits at index 0 and says "no widget" explicitly.
            const cleared = field.validate({ validationMode: ValidationMode.update }, [{ title: "qty", widget: null }, { title: "price", widget: "FieldWidget.60225da27a5b7d4bff0bf701" }], before) as Array<{ title: string; widget?: string }>;
            expect(cleared[0].widget).toBeUndefined();
            expect(cleared[1].widget).toBe("FieldWidget.60225da27a5b7d4bff0bf701");
            const omitted = field.validate({ validationMode: ValidationMode.update }, [{ title: "qty" }, { title: "price" }], before) as Array<{ title: string; widget?: string }>;
            expect(omitted[0].widget).toBe("FieldWidget.60225da27a5b7d4bff0bf701");
        });

        it("keeps pairing by index without the option", async () => {
            const field = new FieldMultiple({ ...withIds(), options: {} });
            const before = [{ _hid: "Item.60225da27a5b7d4bff0bf701", title: "first", note: "n1" }];
            const valid = field.validate({ validationMode: ValidationMode.update }, [{ title: "changed" }], before) as Array<{ _hid?: string; note?: string }>;
            expect(valid[0]._hid).toBe("Item.60225da27a5b7d4bff0bf701");
            expect(valid[0].note).toBe("n1");
        });
    });

    it("should validate data", async () => {
        const field = new FieldMultiple(fieldConfiguration());
        const valid = field.validate({validationMode: ValidationMode.create}, ["hello", "world"]);

        expect(valid).toStrictEqual(["hello", "world"]);
    });

    it("should not load invalid field configuration", async () => {
        expect(() => {
            new FieldMultiple({
                ...fieldConfiguration,
                // @ts-expect-error
                items: {
                    wrong: "string",
                }
            });
        }).toThrow();
    });

    it("should validate optional empty data", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            optional: true,
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toBeUndefined();
    });


    it("required field should be optional on update", async () => {
        const field = new FieldMultiple(fieldConfiguration());
        const valid = field.validate({validationMode: ValidationMode.update}, undefined, ["hello", "world"]);

        expect(valid).toStrictEqual(["hello", "world"]);
    });

    it("should set default value", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            optional: true,
            defaultValue: ["hello", "world"]
        });
        const valid = field.validate({validationMode: ValidationMode.create});

        expect(valid).toStrictEqual(["hello", "world"]);
    });

    it("should throw error on invalid data", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        const data = "my Text";

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error on invalid data inside an array", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        const data = ["my Text", false];

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create}, data);
        }).toThrow();
    });

    it("should throw error on empty value", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        expect(() => {
            const valid = field.validate({validationMode: ValidationMode.create});
        }).toThrow();
    });

    it("should protect the complete field", async () => {
        const field = new FieldMultiple(fieldConfiguration());
        const value1 = field.validate({validationMode: ValidationMode.update}, ["home", "garden"], ["home", "garage"]);
        expect(value1).toEqual(["home", "garden"]);

        const protectedField = field.protect();

        const value2 = protectedField.validate({validationMode: ValidationMode.update}, ["home", "yard"], ["home", "garden"]);
        expect(value2).toEqual(["home", "garden"]);
    });


    it("should protect partial values of the field", async () => {
        const field = new FieldMultiple(fieldConfiguration()).protect("0");

        const value = field.validate({validationMode: ValidationMode.update}, ["home", "garage"], ["homie", "garage"]);

        expect(value).toEqual(["homie", "garage"]);
    });

    it("should protect partial values of the field 2", async () => {
        const field = new FieldMultiple(fieldConfiguration()).protect("1");

        const value = field.validate({validationMode: ValidationMode.update}, ["home", "garden", "garage"], ["homie", "garage"]);

        expect(value).toEqual(["home", "garage", "garage"]);
    });

    it("should add values", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        const value = field.validate({validationMode: ValidationMode.update}, ["home", "garden", "garage"], ["homie"]);

        expect(value).toEqual(["home", "garden", "garage"]);
    });


    it("should remove elements from array", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        const value = field.validate({validationMode: ValidationMode.update}, ["home", "garden"], ["home", "garden", "garage"]);

        expect(value).toEqual(["home", "garden"]);
    });


    it("should remove a element in the middle", async () => {
        const field = new FieldMultiple(fieldConfiguration());

        const value = field.validate({validationMode: ValidationMode.update}, ["home", null, "garage"], ["home", "garden", "garage"]);

        expect(value).toEqual(["home", "garage"]);
    });


    it("should not remove a protected field", async () => {
        const field = new FieldMultiple(fieldConfiguration()).protect("1");

        const value = field.validate({validationMode: ValidationMode.update}, ["home", null, "garage"], ["home", "garden", "garage"]);

        expect(value).toEqual(["home", "garden", "garage"]);
    });


    it("should protect partial values of the field with sub document items", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            items: {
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
            }
        })
        .protect("0")
        .protect("1.highlighted")
        .protect("*.featured") // wildcard to protect a sub field of all entries.
        .protect("2.label")
        .protect("2.highlighted");

        const value = field.validate({validationMode: ValidationMode.update},
        [
            {label: "homie", highlighted: true, featured: false},
            {label: "garden", highlighted: true, featured: true},
            {label: "yard", highlighted: false, featured: true},
            {label: "boat", highlighted: true, featured: true},
        ], [
            {label: "home", highlighted: false, featured: false},
            {label: "gardens", highlighted: false, featured: false},
            {label: "garage", highlighted: true, featured: false},
        ]);

        expect(value).toEqual([
            {label: "home", highlighted: false, featured: false},
            {label: "garden", highlighted: false, featured: false},
            {label: "garage", highlighted: true, featured: false},
            {label: "boat", highlighted: true, featured: true},
        ]);
    });


    it("should take initial value of a protected field", async () => {
        const field = new FieldMultiple(fieldConfiguration()).protect();
        const value = field.validate({validationMode: ValidationMode.create}, ["label1", "tag2"]);
        expect(value).toEqual(["label1", "tag2"]);
    });



    it("should validate forbidden field as undefined", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            optional: true,
        });
        field.forbid();

        const valid = field.validate({validationMode: ValidationMode.create}, ["label1", "tag2"]);

        expect(valid).toBeUndefined();
    });


    it("forbidden field on update should return old value", async () => {
        const field = new FieldMultiple(fieldConfiguration());
        field.forbid();
        const valid = field.validate({validationMode: ValidationMode.update}, ["label1", "tag2"], ["label", "tag"]);

        expect(valid).toEqual(["label", "tag"]);
    });


    it("should validate forbidden subfield as undefined", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            items: {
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
            }
        });
        field.forbid("label");

        const valid = field.validate({validationMode: ValidationMode.create}, [
            {label: "homie", highlighted: true, featured: false},
            {label: "homie2", highlighted: false, featured: false},
        ]);

        expect(valid).toEqual([
            {highlighted: true, featured: false},
            {highlighted: false, featured: false},
        ]);
    });

    it("should validate options min/max data", async () => {
        const field = new FieldMultiple({
            ...fieldConfiguration(),
            options: {
                _hid: "",
                max: 5,
                min: 2,
            }
        });
        const valid = field.validate({validationMode: ValidationMode.create}, ["hello", "world"]);
        expect(valid).toStrictEqual(["hello", "world"]);

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, ["one"]);
        }).toThrow();

        expect(() => {
            field.validate({validationMode: ValidationMode.create}, ["one", "two", "three", "four", "five", "six"]);
        }).toThrow();
    });

    it("updateItems 'replace' must not inherit old item keys at the same index", async () => {
        const documentItems: () => IFieldMultiple["items"] = () => ({
            type: "field",
            name: "test",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "document",
            label: "Edge",
            fields: {
                from: {
                    type: "field",
                    name: "test",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "From",
                },
                fromBranch: {
                    type: "field",
                    name: "test",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "From branch",
                    optional: true,
                },
            }
        });
        const before = [
            {from: "n5", fromBranch: "true"},
            {from: "n5", fromBranch: "false"},
        ];
        const sent = [
            {from: "n6"},
            {from: "n1"},
        ];

        // Default index-pairing: the absent optional key resurrects the OLD
        // item's value at the same position.
        const merged = new FieldMultiple({ ...fieldConfiguration(), items: documentItems() })
            .validate({validationMode: ValidationMode.update}, sent, before);
        expect(merged).toEqual([
            {from: "n6", fromBranch: "true"},
            {from: "n1", fromBranch: "false"},
        ]);

        // With updateItems 'replace' the sent array is authoritative.
        const replaced = new FieldMultiple({
            ...fieldConfiguration(),
            items: documentItems(),
            options: { updateItems: "replace" },
        }).validate({validationMode: ValidationMode.update}, sent, before);
        expect(replaced).toEqual([
            {from: "n6"},
            {from: "n1"},
        ]);
    });

});
