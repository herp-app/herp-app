import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import { getBulkOperationsForField } from "./BulkOperationUtils.js";

describe("BulkOperationUtils.getBulkOperationsForField", () => {

    it("offers set/append/prepend for a required string field, clear only when optional", () => {
        const field = ConfigurationGenerator.fields.fieldString();
        const required = getBulkOperationsForField({ ...field, optional: false });
        expect(Object.keys(required)).toEqual(["set", "append", "prepend"]);

        const optional = getBulkOperationsForField({ ...field, optional: true });
        expect(Object.keys(optional)).toEqual(["set", "append", "prepend", "clear"]);
        expect(optional.clear.fieldType).toBe("boolean");
    });

    it("types the value field like the source field and drops protection/defaults", () => {
        const field = { ...ConfigurationGenerator.fields.fieldString(), protected: true, defaultValue: "x" };
        const operations = getBulkOperationsForField(field);
        expect(operations.set.fieldType).toBe("string");
        expect(operations.set.protected).toBe(false);
        expect(operations.set.optional).toBe(true);
        expect(operations.set.defaultValue).toBeUndefined();
        expect(operations.set.name).toBe("set");
    });

    it("offers no text operations on numbers", () => {
        const operations = getBulkOperationsForField({ ...ConfigurationGenerator.fields.fieldNumber(), optional: true });
        expect(Object.keys(operations)).toEqual(["set", "clear"]);
    });

    it("offers item operations on a multiple, typed by the items", () => {
        const multiple = ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldReference({ type: "Content__his__tags" }));
        const operations = getBulkOperationsForField({ ...multiple, optional: true });
        expect(Object.keys(operations)).toEqual(["set", "addItems", "removeItems", "clear"]);
        expect(operations.set.fieldType).toBe("multiple");
        expect(operations.addItems.fieldType).toBe("multiple");
        expect((operations.addItems as unknown as { items: { fieldType: string } }).items.fieldType).toBe("reference");
    });

    it("offers nothing for types without an entry", () => {
        expect(getBulkOperationsForField({ ...ConfigurationGenerator.fields.fieldString(), fieldType: "serial" })).toEqual({});
    });
});
