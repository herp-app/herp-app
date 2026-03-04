import { jest } from '@jest/globals';
import BaseCollection, { type IValues } from "../fields/BaseCollection.js";
import FieldString from "../fields/fields/FieldString.js";
import SchemaBase from "./SchemaBase.js";

class SchemaTest extends SchemaBase {}

describe("Schema Base Tests", () => {

    const schema: SchemaTest = new SchemaTest("Field").setField("text", new FieldString({type: "field", name: "test", bundle: "Bundle.60225c7f7b6d3248e45a5f00", fieldType: "string", label: "Text"}));

    it("should build valid data", async () => {
        const values: IValues = {text: "Test Text"};
        const data = schema.build(values);
        expect(data).toBeInstanceOf(BaseCollection);
        expect(data.values).toEqual(values);
    });


    it("should not build invalid data", async () => {
        const values: IValues = {text2: "Test Text"};
        expect(() => {
            const data = schema.build(values);
        }).toThrow();
    });

    it("should export the schemas definition", () => {
        const definition = schema.getDefinition();
        expect(definition).toHaveProperty("text");
        expect(definition.text.label).toEqual("Text");
    });


    it("should protect a field", () => {
        const fieldSpy = jest.spyOn(schema.fields.text, "protect");
        schema.protectField("text");

        expect(fieldSpy).toHaveBeenCalled();
        expect(fieldSpy).toHaveBeenCalledWith("");

        fieldSpy.mockClear();
    });

    it("should protect a field chain", () => {
        const fieldSpy = jest.spyOn(schema.fields.text, "protect");
        schema.protectField("text.free");

        expect(fieldSpy).toHaveBeenCalled();
        expect(fieldSpy).toHaveBeenCalledWith("free");

        fieldSpy.mockClear();
    });


    it("should protect a set of fields", () => {
        const fieldSpy = jest.spyOn(schema.fields.text, "protect");
        schema.protectFields([
            "text",
            "text.free"
        ]);

        expect(fieldSpy).toHaveBeenCalledTimes(2);

        fieldSpy.mockClear();
    });

    it("should forbidd a field", () => {
        const fieldSpy = jest.spyOn(schema.fields.text, "forbid");
        schema.forbidField("text");

        expect(fieldSpy).toHaveBeenCalledTimes(1);

        fieldSpy.mockClear();
    });

});
