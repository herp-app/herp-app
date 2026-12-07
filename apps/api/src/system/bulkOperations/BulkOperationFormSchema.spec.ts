import { jest } from "@jest/globals";

// A measure reads its units from ListService, which loads lists through ConfigurationService
const getConfigurationsByType = jest.fn<() => Promise<Array<unknown>>>().mockResolvedValue([]);
jest.unstable_mockModule("../configurations/ConfigurationService.js", () => ({
    default: { getInstance: () => ({ getConfigurationsByType }) },
}));

const { default: ConfigurationGenerator } = await import("../../../test/ConfigurationGenerator.js");
const { default: ListService } = await import("../lists/ListService.js");
const { default: Schema } = await import("../schemas/Schema.js");
const { default: HerpId } = await import("../utils/idProvider/IdProvider.js");
const { default: BulkOperationFormSchema } = await import("./BulkOperationFormSchema.js");

/**
 * @file Unit tests for the bulk form schema: one block per editable field path, with the offered
 * operations as sub-fields. System, protected, read-only and non-editable fields are left out, and
 * nothing below a multiple, a block, a keyValue or a dateRange is offered. A measure offers its
 * parts, never itself.
 */

beforeAll(async () => {
    await ListService.getInstance().init();
});

describe("BulkOperationFormSchema", () => {

    it("offers one block per editable field with the operations as sub-fields", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            enum: { ...ConfigurationGenerator.fields.fieldEnumeration(), name: "enum", optional: true },
            bol: { ...ConfigurationGenerator.fields.fieldBoolean(), name: "bol" },
        });

        const bulkSchema = new BulkOperationFormSchema(schema);
        const definition = bulkSchema.getDefinition();

        expect(bulkSchema.name).toEqual("BulkOperationFormTest");
        expect(definition.operations.fieldType).toBe("multiple");
        expect(definition.operations.items["fieldType"]).toBe("block");

        const blocks = definition.operations.items["fields"];
        expect(Object.keys(blocks.title.fields)).toEqual(["set", "append", "prepend"]);
        expect(Object.keys(blocks.enum.fields)).toEqual(["set", "clear"]);
        expect(Object.keys(blocks.bol.fields)).toEqual(["set"]);
        // The schema's automatic _hid never leaks into the operation blocks.
        expect(blocks.title.fields).not.toHaveProperty("_hid");
    });

    it("skips system, protected, read-only and non-editable fields", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            createdAt: { ...ConfigurationGenerator.fields.fieldString(), name: "createdAt" },
            locked: { ...ConfigurationGenerator.fields.fieldString(), name: "locked", protected: true },
            readOnly: { ...ConfigurationGenerator.fields.fieldString(), name: "readOnly", options: { disabled: true } },
            secret: { ...ConfigurationGenerator.fields.fieldString(), name: "secret", forbidden: true },
        });

        const blocks = new BulkOperationFormSchema(schema).getDefinition().operations.items["fields"];
        expect(Object.keys(blocks)).toEqual(["title"]);
    });

    it("offers document sub-fields by path but nothing below a multiple or a block", () => {
        const schema = new Schema("Test").load({
            address: ConfigurationGenerator.fields.fieldDocument({
                street: { ...ConfigurationGenerator.fields.fieldString(), name: "street" },
            }),
            positions: ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldDocument({
                amount: { ...ConfigurationGenerator.fields.fieldNumber(), name: "amount" },
            })),
            variant: ConfigurationGenerator.fields.fieldBlock({
                text: { ...ConfigurationGenerator.fields.fieldString(), name: "text" },
            }),
        });

        const blocks = new BulkOperationFormSchema(schema).getDefinition().operations.items["fields"];
        expect(Object.keys(blocks)).toEqual(["address/street", "positions"]);
        // The multiple itself is editable as a whole (set / add / remove items) —
        // only paths INTO its items are not offered.
        expect(Object.keys(blocks.positions.fields)).toEqual(["set", "addItems", "removeItems"]);
    });

    it("offers nothing below a keyValue: a field path has no key of an entry", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            captions: {
                _hid: new HerpId("Field__keyValue").toString(),
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "field",
                fieldType: "keyValue",
                name: "captions",
                label: "Captions",
                items: ConfigurationGenerator.fields.fieldDocument({
                    caption: { ...ConfigurationGenerator.fields.fieldString(), name: "caption" },
                }),
            },
        });

        const blocks = new BulkOperationFormSchema(schema).getDefinition().operations.items["fields"];
        expect(Object.keys(blocks)).toEqual(["title"]);
    });

    it("offers neither a dateRange nor any of its parts: they only make sense together", () => {
        const schema = new Schema("Test").load({
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            range: {
                _hid: "Field__dateRange.6b06c55c86fc6e5d1745b3b0",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "field",
                fieldType: "dateRange",
                name: "range",
                label: "Range",
                optional: true,
            },
        });

        const blocks = new BulkOperationFormSchema(schema).getDefinition().operations.items["fields"];
        expect(Object.keys(blocks)).toEqual(["title"]);
    });

    it("offers the parts of a measure, never the measure itself", () => {
        const schema = new Schema("Test").load({
            price: {
                _hid: "Field__measure.6a8d70b988ae3a513fa03f70",
                bundle: "Bundle.60225c7f7b6d3248e45a5f00",
                type: "field",
                fieldType: "measure",
                name: "price",
                label: "Price",
                optional: true,
                options: { dimension: "duration" },
            },
        });

        const paths = Object.keys(new BulkOperationFormSchema(schema).getDefinition().operations.items["fields"]);
        expect(paths).toEqual(expect.arrayContaining(["price/amount", "price/unit"]));
        expect(paths).not.toContain("price");
    });
});
