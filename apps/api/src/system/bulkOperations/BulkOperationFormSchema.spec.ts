import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import Schema from "../schemas/Schema.js";
import HerpId from "../utils/idProvider/IdProvider.js";
import BulkOperationFormSchema from "./BulkOperationFormSchema.js";

/**
 * @file Unit tests for the bulk form schema: one block per editable field path, with the offered
 * operations as sub-fields. System, protected, read-only and non-editable fields are left out, and
 * nothing below a multiple, a block or a keyValue is offered.
 */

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
});
