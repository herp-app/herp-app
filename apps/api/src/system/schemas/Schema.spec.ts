import BaseCollection, { IValues } from "../fields/BaseCollection.js";
import FieldBoolean, { IFieldBoolean } from "../fields/fields/FieldBoolean.js";
import FieldString from "../fields/fields/FieldString.js";
import Schema from "./Schema.js";

jest.mock('../utils/idProvider/IdProvider', () => {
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
        expect(data.values).toEqual({
            _hid: "BaseCollection.60225da27a5b7d4bff0bf776",
            ...values
        });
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

});
