import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterFormSchema from "./FilterFormSchema.js";

describe("Testing FilterFormSchema", () => {

    it("get a filter schema out of a schema", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterFormSchema(schema);

        expect(filterSchema.name).toEqual("FilterFormTest");
        
        expect(filterSchema.getDefinition()).toHaveProperty("filters");
        expect(filterSchema.getDefinition().filters.fieldType).toBe("multiple");
        expect(filterSchema.getDefinition().filters.items["fieldType"]).toBe("block");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition().filters.items["fields"]["enum"]).not.toHaveProperty("$eq");
        expect(filterSchema.getDefinition().filters.items["fields"]).toHaveProperty("bol");
        expect(() => {
            filterSchema.build({
                fields: {
                    title: {$eq: "Test"},
                    enum: {$in: ["one"]},
                    bol: {$eq: true},
                }
            });
        }).not.toThrowError();

    });
});