import ConfigurationGenerator from "../../../test/ConfigurationGenerator";
import Schema from "../schemas/Schema";
import FilterSchema from "./FilterSchema";

describe("Testing FilterSchema", () => {

    it("get a filter schema out of a schema", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()).toHaveProperty("title");
        expect(filterSchema.getDefinition()).toHaveProperty("enum");
        expect(filterSchema.getDefinition().enum.fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()).toHaveProperty("bol");
        expect(() => {
            filterSchema.build({
                title: {$eq: "Test"},
                enum: {$in: ["one"]},
                bol: {$eq: true},
            });
        }).not.toThrowError();
    });

    it("get a filter schema out of a schema with $not", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()).toHaveProperty("title");
        expect(filterSchema.getDefinition()).toHaveProperty("enum");
        expect(filterSchema.getDefinition().enum.fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()).toHaveProperty("bol");
        let filterToBuild = {
            title: {$not: {$eq: "Test"}},
            enum: {$in: ["one"]},
            bol: {$eq: true},
        };

        expect(() => {
            filterSchema.build(filterToBuild);
        }).not.toThrowError();
        expect(filterSchema.build(filterToBuild).getValuesSave()).toEqual(filterToBuild);
    });


});