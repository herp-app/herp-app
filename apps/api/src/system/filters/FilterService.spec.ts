import ConfigurationGenerator from "../../../test/ConfigurationGenerator";
import Schema from "../schemas/Schema";
import FilterFormSchema from "./FilterFormSchema";
import FilterSchema from "./FilterSchema";
import FilterService from "./FilterService";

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