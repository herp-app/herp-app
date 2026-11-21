import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterFormSchema from "./FilterFormSchema.js";
import FilterSchema from "./FilterSchema.js";
import FilterService from "./FilterService.js";

/**
 * @file Tests of FilterService: the filter and filter form schemas it builds and keeps per schema
 * name, and dropping them when a schema is rebuilt with other fields.
 */

describe("Testing FilterService", () => {

    it('smoke test', () => {
        expect(FilterService.getInstance()).toBeInstanceOf(FilterService);
    });

    it("get a filter schema", async () => {
        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
        });
        const filterSchema = FilterService.getInstance().getFilterSchema(schema);

        expect(filterSchema).toBeInstanceOf(FilterSchema);
    });

    it("get a form filter schema", async () => {
        const schema = new Schema("Test").load({
            title: ConfigurationGenerator.fields.fieldString(),
        });
        const filterSchema = FilterService.getInstance().getFilterFormSchema(schema);

        expect(filterSchema).toBeInstanceOf(FilterFormSchema);
    });

    it("keeps a filter schema per name until the schema is rebuilt", () => {
        const before = new Schema("Rebuilt").load({ title: ConfigurationGenerator.fields.fieldString() });
        const after = new Schema("Rebuilt").load({
            title: ConfigurationGenerator.fields.fieldString(),
            added: ConfigurationGenerator.fields.fieldString(),
        });

        const cached = FilterService.getInstance().getFilterSchema(before);
        expect(FilterService.getInstance().getFilterSchema(after)).toBe(cached);
        expect(cached.isKnownPath("added")).toBe(false);

        FilterService.getInstance().forget("Rebuilt");

        expect(FilterService.getInstance().getFilterSchema(after).isKnownPath("added")).toBe(true);
    });
});