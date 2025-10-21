import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import FilterFormSchema from "./FilterFormSchema.js";
import FilterSchema from "./FilterSchema.js";
import FilterService from "./FilterService.js";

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
});