import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterSchema from "./FilterSchema.js";

describe("Testing FilterSchema", () => {

    it("get a filter schema out of a schema", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);
        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition()["fields"]["fields"]["enum"].fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("bol");
        expect(() => {
            filterSchema.build({fields: {
                title: {$eq: "Test"},
                enum: {$in: ["one"]},
                bol: {$eq: true},
            }});
        }).not.toThrow();
    });

    it("get a filter schema out of a schema with $not", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        expect(filterSchema.name).toEqual("FilterTest");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("title");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("enum");
        expect(filterSchema.getDefinition()["fields"]["fields"]["enum"].fields).toHaveProperty("$eq");
        expect(filterSchema.getDefinition()["fields"]["fields"]).toHaveProperty("bol");
        let filterToBuild = {fields: {
            title: {$not: {$eq: "Test"}},
            enum: {$in: ["one"]},
            bol: {$eq: true},
        }};

        expect(() => {
            filterSchema.build(filterToBuild);
        }).not.toThrow();
        expect(filterSchema.build(filterToBuild).cloneValues()).toEqual(filterToBuild);
    });

    it("preserves flat and nested $or / $and logical operators", async () => {

        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
            enum: ConfigurationGenerator.fields.fieldEnumeration(),
            bol: ConfigurationGenerator.fields.fieldBoolean(),
        });

        const filterSchema = new FilterSchema(schema);

        // flat $or — the case that previously got stripped and matched everything
        const orFilter = { fields: { $or: [
            { title: { $eq: "A" } },
            { bol: { $eq: true } },
        ] } };
        expect(() => filterSchema.build(orFilter)).not.toThrow();
        expect(filterSchema.build(orFilter).cloneValues()).toEqual(orFilter);

        // nested $or → $and
        const nested = { fields: { $or: [
            { $and: [
                { title: { $eq: "A" } },
                { enum: { $in: ["one"] } },
            ] },
            { bol: { $eq: true } },
        ] } };
        expect(() => filterSchema.build(nested)).not.toThrow();
        expect(filterSchema.build(nested).cloneValues()).toEqual(nested);
    });


});