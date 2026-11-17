import { jest } from '@jest/globals';
import Joi from "joi";
import { deepOmit } from "../utils/helper.js";
import type { IValues } from "../fields/BaseCollection.js";
import type { ISchema } from "./ISchema.js";
import { isHidOfType } from "herp-types";

/**
 * @file Unit tests of SchemaStarter, a schema made from a Joi object. They cover building valid and
 * invalid data, new and existing hids, protected and forbidden fields, and the schema definition
 * made from the Joi object with and without meta. IdProvider is mocked, so every new hid is the same.
 */

// Register mock BEFORE importing dependent modules
jest.unstable_mockModule('../utils/idProvider/IdProvider', () => {
    return {
        default:  jest.fn().mockImplementation(() => {
            return {
                toString: () => {
                    return 'BaseCollection.60225da27a5b7d4bff0bf776';
                },
            };
        }),
    };
});

// Dynamic imports of modules that depend on IdProvider
const { default: BaseCollection } = await import("../fields/BaseCollection.js");
const { default: SchemaStarter } = await import("./SchemaStarter.js");

/**
 * @file Tests of SchemaStarter, the joi-backed schema of the field definitions: building, hids,
 * forbidden and protected keys, an update merged onto the stored definition — a list in it
 * replacing the stored list — and the definition it describes.
 */

describe("Schema Starter Tests", () => {

    const validationObject = Joi.object().keys({
        text: Joi.string().required(),
    });

    let schema: InstanceType<typeof SchemaStarter> = new SchemaStarter("BaseCollection", validationObject);

    beforeEach(() => {
        schema = new SchemaStarter("BaseCollection", validationObject);
    });

    it("should build valid data", async () => {
        const values: IValues = {text: "Test Text"};
        const data = schema.build(values);
        expect(data).toBeInstanceOf(BaseCollection);
        expect(data.values).toEqual({
            _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
            ...values
        });
    });


    it("should not build invalid data", async () => {
        const values: IValues = {text2: "Test Text"};
        expect(() => {
            const data = schema.build(values);
        }).toThrow();
    });

    it("should generate new hid", async () => {
        const values: IValues = {text: "Test Text"};
        const data = schema.build(values);

        expect(data).toBeInstanceOf(BaseCollection);
        expect(data.values).toEqual({
            _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
            ...values
        });
    });

    it("should accept existing hid", async () => {
        const values: IValues = {_hid: "BaseCollection.60631a1d60c72714b1dbcf2f", text: "Test Text"};
        const data = schema.build(values);

        expect(data).toBeInstanceOf(BaseCollection);
        expect(data.values).toEqual({
            _hid: "BaseCollection.60631a1d60c72714b1dbcf2f",
            ...values
        });
    });

    it("should strip value of forbidden field", async () => {
        const values: IValues = {text: "Test Text"};
        schema.forbidField("text");
        const data = schema.build(values);
        expect(isHidOfType(data.values._hid, "BaseCollection")).toBe(true);
        expect(deepOmit(data.values, ["_hid"])).toEqual({});
    });

    it("should define a joi schema as ISchema on getDefinition", () => {
        const mySchema = new SchemaStarter("BaseCollection", Joi.object().keys({
            text: Joi.string().label("Text").optional(),
            document: Joi.object().keys({
                myText: Joi.string().label("Text"),
                myNumber: Joi.number().label("Number"),
            }),
            multiple: Joi.array().items(
                Joi.string().label("Text"),
            ).label("Multiple"),
            multipleDocument: Joi.array().items(
                Joi.object().keys({
                    myBoolean: Joi.boolean().label("Boolean"),
                    myNumber: Joi.number().label("Number"),
                }),
            ),
        }));

        const schemaDefinition = mySchema.getDefinition();

        const shouldBeResult: ISchema = {
            _hid: {type: "field", name: "_hid", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "hid", label: "hERP ID", optional: false, },
            text: {type: "field", name: "text", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text", optional: true, },
            document: {type: "field", name: "document", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document", label: "document", optional: false, fields: {
                myText: {type: "field", name: "myText", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text", optional: false},
                myNumber: {type: "field", name: "myNumber", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "number", label: "Number", optional: false},
            }},
            multiple: {type: "field", name: "multiple", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple", label: "Multiple", optional: false, items: {
                type: "field", name: "items", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text", optional: false
            }},
            multipleDocument: {type: "field", name: "multipleDocument", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "multiple", optional: false, label: "multipleDocument", items: {
                type: "field", name: "items", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "document", label: "items", optional: false, fields: {
                    myBoolean: {type: "field", name: "myBoolean", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Boolean", optional: false},
                    myNumber: {type: "field", name: "myNumber", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "number", label: "Number", optional: false},
                }
            }},
        };

        expect(deepOmit(schemaDefinition as IValues, ["_hid"], (key, value) => typeof value === "string")).toEqual(shouldBeResult);
    });


    it("should update value of a field", async () => {
        const values: IValues = {text: "Test Text", _hid: "BaseCollection.60225da27a5b7d4bff0bf776"};
        const data = schema.build({text: "Hello World"}, values);
        expect(data.values).toEqual({_hid: "BaseCollection.60225da27a5b7d4bff0bf776", text: "Hello World" });
    });

    it("should not update value of a protected field", async () => {
        const values: IValues = {text: "Test Text", _hid: "BaseCollection.60225da27a5b7d4bff0bf776"};
        schema.protectField("text");
        const data = schema.build({text: "Hello World"}, values);
        expect(data.values).toEqual({_hid: "BaseCollection.60225da27a5b7d4bff0bf776", text: "Test Text" });
    });

    it("should accept existing hid", async () => {
        const values: IValues = {_hid: "BaseCollection.60631a1d60c72714b1dbcf2f", text: "Test Text"};
        const data = schema.build(values);

        expect(data).toBeInstanceOf(BaseCollection);
        expect(data.values).toEqual({
            _hid: "BaseCollection.60631a1d60c72714b1dbcf2f",
            ...values
        });
    });

    it("should strip value of forbidden field", async () => {
        const values: IValues = {text: "Test Text"};
        schema.forbidField("text");
        const data = schema.build(values);
        expect(isHidOfType(data.values._hid, "BaseCollection")).toBe(true);
        expect(deepOmit(data.values, ["_hid"])).toEqual({});
    });

    it("should define a joi schema with meta as ISchema on getDefinition", () => {
        const mySchema = new SchemaStarter("BaseCollection", Joi.object().keys({
            items: Joi.object().pattern(Joi.string(), [Joi.string()]).label("Items").meta({fieldType: "keyValue"}),
        }));

        const schemaDefinition = mySchema.getDefinition();

        const shouldBeResult: ISchema = {
            _hid: {type: "field", name: "_hid", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "hid", label: "hERP ID", optional: false, },
            items: {
                type: "field",
                name: "items",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "keyValue",
                label: "Items",
                optional: false,
                items: {
                    name: "item",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "item",
                    optional: false,
                    type: "field",
                }
            },
        };

        expect(deepOmit(schemaDefinition as IValues, ["_hid"], (key, value) => typeof value === "string") ).toEqual(shouldBeResult);
    });


    // Merged index by index, a list in an update could never shrink or be emptied: a field's
    // `references` [A, B] updated to [B] stayed [B, B] (B taking A's `path`), [A] updated to [] stayed [A].
    describe("an update holding a list", () => {
        const listSchema = new SchemaStarter("BaseCollection", Joi.object().keys({
            text: Joi.string().required(),
            references: Joi.array().items(Joi.object({ type: Joi.string().required(), path: Joi.string().optional() })).optional(),
            options: Joi.object({ units: Joi.array().items(Joi.string()).optional(), min: Joi.number().optional() }).optional(),
        }));
        const stored = (): IValues => ({
            _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
            text: "Links",
            references: [{ type: "Content__crm__customers", path: "name" }, { type: "Content__sales__orders" }],
            options: { units: ["kg", "g"], min: 1 },
        });

        it("replaces the stored list by a shorter one, keeping nothing of the items it replaces", async () => {
            const data = listSchema.build({ references: [{ type: "Content__sales__orders" }] }, stored());
            expect(data.values.references).toEqual([{ type: "Content__sales__orders" }]);
        });

        it("replaces it by items with a path", async () => {
            const data = listSchema.build({ references: [{ type: "Content__sales__orders", path: "number" }] }, stored());
            expect(data.values.references).toEqual([{ type: "Content__sales__orders", path: "number" }]);
        });

        it("empties it", async () => {
            const data = listSchema.build({ references: [] }, stored());
            expect(data.values.references).toEqual([]);
        });

        it("replaces a list inside a document, merging the document's other keys", async () => {
            const data = listSchema.build({ options: { units: ["kg"] } }, stored());
            expect(data.values.options).toEqual({ units: ["kg"], min: 1 });
        });

        it("keeps the stored list when the update leaves it out", async () => {
            const data = listSchema.build({ text: "Records" }, stored());
            expect(data.values).toEqual({ ...stored(), text: "Records" });
        });

        it("shares no list with the stored definition or the update", async () => {
            const before = stored();
            const update: IValues = { references: [{ type: "Content__sales__orders" }] };
            const data = listSchema.build(update, before);
            (data.values.references as Array<IValues>)[0].type = "changed";
            (data.values.options as { units: Array<string> }).units.push("t");

            expect(before).toEqual(stored());
            expect(update).toEqual({ _hid: before._hid, references: [{ type: "Content__sales__orders" }] });
        });
    });


});
