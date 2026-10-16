import FieldString from "../fields/fields/FieldString.js";
import Schema from "../schemas/Schema.js";
import LabelService from "./LabelService.js";

// A real schema carries the `_hid` field the list matching relies on.
class SchemaTest extends Schema {}

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";
const field = (name: string) => new FieldString({ type: "field", name, bundle: BUNDLE, fieldType: "string", label: name });

describe("LabelService", () => {
    it("labels by the schema's declared template", async () => {
        const schema = new SchemaTest("Test")
            .setField("number", field("number"))
            .setField("name", field("name"))
            .setReferenceLabel("{{context(referencedContent:./number)}} {{context(referencedContent:./name)}}");
        const collection = schema.build({ number: "A-1", name: "Alu" });

        const output = await LabelService.getInstance().attach<{ _hid: string; number: string; name: string; _label?: string }>({ _hid: "Test.000000000000000000000001", number: "A-1", name: "Alu" }, collection);
        expect(output?._label).toBe("A-1 Alu");
    });

    it("labels a schema with a label field by that field unless it declares a template", async () => {
        const schema = new SchemaTest("Test").setField("label", field("label"));
        expect(schema.getReferenceLabel()).toBe("{{context(referencedContent:./label)}}");
        expect(await LabelService.getInstance().labelOf(schema.build({ label: "Customers" }))).toBe("Customers");
    });

    it("ignores plain-text templates and labels schemas without a template by the default fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setReferenceLabel("static");
        expect(schema.getReferenceLabel()).toBeUndefined();
        const values = { _hid: "Test.000000000000000000000001", name: "x" };
        expect(await LabelService.getInstance().attach(values, schema.build({ name: "x" }))).toBe(values);
        expect(values).toHaveProperty("_label", "x");
    });

    it("prefers title over name without a template, and skips empty fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setField("title", field("title"));
        expect(await LabelService.getInstance().labelOf(schema.build({ name: "his", title: "HIS Print" }))).toBe("HIS Print");
        expect(await LabelService.getInstance().labelOf(schema.build({ name: "his", title: "x" }), { name: "his", title: "" })).toBe("his");
    });

    it("falls back to the default fields when the template resolves to nothing", async () => {
        const schema = new SchemaTest("Test")
            .setField("number", field("number"))
            .setField("name", field("name"))
            .setReferenceLabel("{{context(referencedContent:./number)}}");
        expect(await LabelService.getInstance().labelOf(schema.build({ number: "A-1", name: "Alu" }), { number: "", name: "Alu" })).toBe("Alu");
    });

    it("labels the permission-filtered output, not hidden fields", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name")).setField("title", field("title"));
        const collection = schema.build({ name: "visible", title: "secret" });
        const output: { _hid: string; name: string; _label?: string } = { _hid: "Test.000000000000000000000001", name: "visible" };
        await LabelService.getInstance().attach(output, collection);
        expect(output._label).toBe("visible");
    });

    it("attaches default labels to lists of schemas without a template", async () => {
        const schema = new SchemaTest("Test").setField("name", field("name"));
        const a = schema.build({ _hid: "Test.000000000000000000000001", name: "A" });
        const b = schema.build({ _hid: "Test.000000000000000000000002", name: "B" });
        const outputs: Array<{ _hid: string; name: string; _label?: string }> = [
            { _hid: "Test.000000000000000000000002", name: "B" },
            { _hid: "Test.000000000000000000000001", name: "A" },
        ];
        await LabelService.getInstance().attachAll(outputs, [a, b]);
        expect(outputs.map((output) => output._label)).toEqual(["B", "A"]);
    });

    it("matches list outputs to their collections by hid", async () => {
        const schema = new SchemaTest("Test").setField("label", field("label"));
        const a = schema.build({ _hid: "Test.000000000000000000000001", label: "A" });
        const b = schema.build({ _hid: "Test.000000000000000000000002", label: "B" });
        const outputs = [{ _hid: "Test.000000000000000000000002", label: "B" }, { _hid: "Test.000000000000000000000001", label: "A" }];
        await LabelService.getInstance().attachAll(outputs, [a, b]);
        expect(outputs.map((o) => (o as { _label?: string })._label)).toEqual(["B", "A"]);
    });
});
