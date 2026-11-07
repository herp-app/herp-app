import { jest } from '@jest/globals';
import _ from "lodash";
import type { IValues } from "../fields/BaseCollection.js";
import type { IFieldBoolean } from "../fields/fields/FieldBoolean.js";
import type { IFieldString } from "../fields/fields/FieldString.js";
import { isHidOfType } from "herp-types";

/**
 * @file Unit tests of Schema. They cover adding and loading fields, building valid and invalid data,
 * unknown fields in normal and strict mode, and defaults that still hold an unresolved expression.
 * They also check that the value of a sensitive field stays out of validation errors, and that an
 * update works when the stored values have a key named "hasOwnProperty".
 * IdProvider is mocked, so every new hid is the same.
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
const { default: FieldBoolean } = await import("../fields/fields/FieldBoolean.js");
const { default: FieldString } = await import("../fields/fields/FieldString.js");
const { default: Schema } = await import("./Schema.js");
const { default: ValidationError } = await import("./ValidationError.js");


describe("Schema Tests", () => {

    it("should add a field to the schema via addField method", async () => {
        const schema = new Schema("BaseCollection").setField("text", new FieldString({type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"}));

        expect(schema.fields).toHaveProperty("text");
        expect(schema.fields.text).toBeInstanceOf(FieldString);
    });


    it("should add a field to the schema via loading method", async () => {
        const field: IFieldBoolean = {type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Checked?"};

        const schema = new Schema("BaseCollection").load({
            checked: field,
        });

        expect(schema.fields).toHaveProperty("checked");
        expect(schema.fields.checked).toBeInstanceOf(FieldBoolean);
    });


    it("should build valid data", async () => {
        const values: IValues = {
            text: "Test Text",
            checked: false,
        };
        const schema = new Schema("BaseCollection")
            .setField("text", new FieldString({type: "field", name: "text", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"}))
            .setField("checked", new FieldBoolean({type: "field", name: "text", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "boolean", label: "Checked?"}));

        const data = schema.build(values);
        expect(data).toBeInstanceOf(BaseCollection);
        expect(isHidOfType(data.values._hid, "BaseCollection")).toBe(true);
        expect(_.omit(data.values, "_hid")).toEqual(values);
    });


    it("should not build invalid data", async () => {
        const schema = new Schema("BaseCollection")
            .setField("text", new FieldString({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "string", label: "Text"}))
            .setField("checked", new FieldBoolean({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "boolean", label: "Checked?"}));

        const values: IValues = {text2: "Test Text"};
        expect(() => {
            const data = schema.build(values);
        }).toThrow();
    });

    it("should strip not existing fields", async () => {
        const schema = new Schema("BaseCollection")
            .setField("text", new FieldString({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "string", label: "Text"}))
            .setField("checked", new FieldBoolean({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "boolean", label: "Checked?"}));

        const values: IValues = {text: "ok", checked: true, text23: "Test Text"};
        expect(() => {
            const data = schema.build(values);
        }).not.toThrow();
    });

    it("should throw error from not existing fields in strict mode", async () => {
        const schema = new Schema("BaseCollection")
            .setField("text", new FieldString({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "string", label: "Text"}))
            .setField("checked", new FieldBoolean({type: "field", bundle: "Bundle.60225c7f7b6d3248e45a5f00", name: "text", fieldType: "boolean", label: "Checked?"}));

        const values: IValues = {text: "ok", checked: true, text23: "Test Text"};
        expect(() => {
            const data = schema.build(values, undefined, {strict: true});
        }).toThrow();
    });


    describe("unresolved expression defaults", () => {

        it("drops a default that still carries an unresolved expression", async () => {
            const schema = new Schema("BaseCollection").load({
                assortment: {
                    type: "field",
                    name: "assortment",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "Assortment",
                    optional: true,
                    // References a frontend-only context — a server-side create
                    // cannot resolve it, so the raw template must never be stored.
                    defaultValue: "{{context(currentTenant:/currentTenant)}}",
                } as IFieldString,
            });

            const collection = schema.build({});

            expect(collection.values).not.toHaveProperty("assortment");
        });


        it("keeps a template default on a store-mode field — there the template IS the value", async () => {
            const schema = new Schema("BaseCollection").load({
                template: {
                    type: "field",
                    name: "template",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "Template",
                    optional: true,
                    expressions: { mode: "store", allowed: [] },
                    defaultValue: "Hello {{context(recipient:/name)}}",
                } as IFieldString,
            });

            const collection = schema.build({});

            expect(collection.values.template).toBe("Hello {{context(recipient:/name)}}");
        });


        it("keeps a plain default and never drops a value sent by the caller", async () => {
            const schema = new Schema("BaseCollection").load({
                plain: {
                    type: "field",
                    name: "plain",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "Plain",
                    optional: true,
                    defaultValue: "fallback",
                } as IFieldString,
                sent: {
                    type: "field",
                    name: "sent",
                    bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                    fieldType: "string",
                    label: "Sent",
                    optional: true,
                } as IFieldString,
            });

            // An expression sent as an actual value is the caller's business —
            // only DEFAULTS are guarded.
            const collection = schema.build({ sent: "{{context(currentTenant:/currentTenant)}}" } as IValues);

            expect(collection.values.plain).toBe("fallback");
            expect(collection.values.sent).toBe("{{context(currentTenant:/currentTenant)}}");
        });
    });


    describe("values with a key named like an Object.prototype member", () => {

        const stringField = (name: string): IFieldString => ({
            type: "field",
            name,
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: name,
            optional: true,
        });

        it("updates a record whose stored values have an own key hasOwnProperty", async () => {
            // A dynamic document builds its values with a schema like this one, one field per entry.
            const schema = new Schema("BaseCollection").load({ hasOwnProperty: stringField("hasOwnProperty"), title: stringField("title") });

            const updated = schema.build({ title: "new" }, { hasOwnProperty: "stored", title: "old" });

            expect(updated.values.title).toBe("new");
            expect(Object.getOwnPropertyDescriptor(updated.values, "hasOwnProperty")?.value).toBe("stored");
        });
    });


    describe("sensitive fields", () => {

        const secretField = (optional: boolean): IFieldString => ({
            type: "field",
            name: "secret",
            bundle: "Bundle.60225c7f7b6d3248e45a5f00",
            fieldType: "string",
            label: "Secret",
            optional,
            sensitive: true,
        });

        const buildError = (schema: InstanceType<typeof Schema>, data: IValues): InstanceType<typeof ValidationError> => {
            try {
                schema.build(data);
            } catch (e) {
                return e as InstanceType<typeof ValidationError>;
            }
            throw new Error("build did not fail");
        };

        it("throws the error of a sensitive field without its value", async () => {
            const schema = new Schema("BaseCollection").load({ secret: secretField(true) });

            const error = buildError(schema, { secret: 987654321 } as unknown as IValues);

            expect(error).toBeInstanceOf(ValidationError);
            expect(error.value).toBeUndefined();
            expect(error.message).not.toContain("987654321");
            expect(error.path).toEqual(["secret"]);
            expect(error.schemaName).toBe("BaseCollection");
        });

        it("keeps the text of an error when no value was sent", async () => {
            const schema = new Schema("BaseCollection").load({ secret: secretField(false) });

            const error = buildError(schema, {});

            expect(error).toBeInstanceOf(ValidationError);
            expect(error.errorText).toContain("required");
        });

        it("keeps the value in the error of a normal field", async () => {
            const schema = new Schema("BaseCollection").load({ plain: { ...secretField(true), name: "plain", sensitive: false } });

            const error = buildError(schema, { plain: 987654321 } as unknown as IValues);

            expect(error.message).toContain("987654321");
        });
    });

});
