import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterFormSchema from "./FilterFormSchema.js";

/**
 * @file Tests of the filter FORM schema served to the filter widget: one condition block per
 * field with its per-type operators, incl. `$exists` on a backwards-reference list.
 */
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
        }).not.toThrow();

    });

    it("offers $in and $exists (has / has no referencing record) for a backwards-reference list", () => {
        const schema = new Schema("Test").load({
            customers: ConfigurationGenerator.fields.fieldMultiple({
                type: "field",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                fieldType: "referenceBackwards",
                name: "customerBack",
                label: "Customers",
                reference: { type: "Content__repro__customers", field: "Field__reference.657b2407a7c3fb2008e1c2ff", fieldKey: "addresses", multiple: true },
            }),
        });

        const block = new FilterFormSchema(schema).getDefinition().filters.items["fields"]["customers"] as { fields: Record<string, unknown> };

        expect(Object.keys(block.fields)).toEqual(["$not", "$in", "$exists"]);
    });
});