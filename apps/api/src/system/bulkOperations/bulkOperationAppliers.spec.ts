import type { ISchema } from "../schemas/ISchema.js";
import ConfigurationGenerator from "../../../test/ConfigurationGenerator.js";
import ValidationError from "../schemas/ValidationError.js";
import { applyBulkOperation, computeBulkPatch, resolveFieldAtPath } from "./bulkOperationAppliers.js";

/**
 * @file Unit tests for the bulk appliers: the value arithmetic of each operation, the patch of one
 * record, and the lookup of a field by its path, which takes own keys only.
 */

describe("bulkOperationAppliers", () => {
    const stringField = ConfigurationGenerator.fields.fieldString();

    describe("applyBulkOperation", () => {
        it("sets and clears", () => {
            expect(applyBulkOperation(stringField, "set", "old", "new")).toBe("new");
            expect(applyBulkOperation(stringField, "clear", "old", undefined)).toBeNull();
        });

        it("refuses set without a value", () => {
            expect(() => applyBulkOperation(stringField, "set", "old", undefined)).toThrow(ValidationError);
        });

        it("appends and prepends, treating an empty previous value as empty text", () => {
            expect(applyBulkOperation(stringField, "append", "Order", " 42")).toBe("Order 42");
            expect(applyBulkOperation(stringField, "prepend", "42", "No. ")).toBe("No. 42");
            expect(applyBulkOperation(stringField, "append", undefined, "x")).toBe("x");
            expect(applyBulkOperation(stringField, "prepend", null, "x")).toBe("x");
        });

        it("adds items without duplicates, comparing references by hid", () => {
            const multiple = ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldReference({ type: "Content__his__tags" }));
            const previous = ["Content__his__tags.a", { _hid: "Content__his__tags.b" }];
            const result = applyBulkOperation(multiple, "addItems", previous, ["Content__his__tags.b", "Content__his__tags.c"]) as unknown[];
            expect(result).toEqual([...previous, "Content__his__tags.c"]);
        });

        it("removes items by hid and starts from an empty list", () => {
            const multiple = ConfigurationGenerator.fields.fieldMultiple(ConfigurationGenerator.fields.fieldString());
            expect(applyBulkOperation(multiple, "removeItems", ["a", "b", "c"], ["b"])).toEqual(["a", "c"]);
            expect(applyBulkOperation(multiple, "addItems", undefined, ["a"])).toEqual(["a"]);
        });
    });

    describe("computeBulkPatch", () => {
        const schema: ISchema = {
            title: { ...ConfigurationGenerator.fields.fieldString(), name: "title" },
            count: { ...ConfigurationGenerator.fields.fieldNumber(), name: "count" },
            address: ConfigurationGenerator.fields.fieldDocument({
                street: { ...ConfigurationGenerator.fields.fieldString(), name: "street" },
                city: { ...ConfigurationGenerator.fields.fieldString(), name: "city" },
            }),
        };

        it("patches only the touched top-level fields and records before/after", () => {
            const current = { _hid: "Content__his__x.1", title: "Old", count: 3, address: { street: "A", city: "B" } };
            const { patch, changes } = computeBulkPatch(schema, current, [
                { field: "title", operation: "append", value: "!" },
            ]);
            expect(patch).toEqual({ _hid: "Content__his__x.1", title: "Old!" });
            expect(changes).toEqual({ title: { before: "Old", after: "Old!" } });
        });

        it("sends a nested edit as the whole top-level value with the leaf replaced", () => {
            const current = { _hid: "Content__his__x.1", address: { street: "A", city: "B" } };
            const { patch, changes } = computeBulkPatch(schema, current, [
                { field: "address/street", operation: "set", value: "New" },
            ]);
            expect(patch).toEqual({ _hid: "Content__his__x.1", address: { street: "New", city: "B" } });
            expect(changes["address/street"]).toEqual({ before: "A", after: "New" });
            // The record's own values stay untouched.
            expect(current.address.street).toBe("A");
        });

        it("applies later operations on top of earlier ones on the same field", () => {
            const current = { _hid: "Content__his__x.1", title: "x" };
            const { patch, changes } = computeBulkPatch(schema, current, [
                { field: "title", operation: "prepend", value: "<" },
                { field: "title", operation: "append", value: ">" },
            ]);
            expect(patch.title).toBe("<x>");
            expect(changes.title).toEqual({ before: "x", after: "<x>" });
        });

        it("rejects unknown fields", () => {
            expect(() => computeBulkPatch(schema, { _hid: "Content__his__x.1" }, [{ field: "nope", operation: "set", value: 1 }])).toThrow(ValidationError);
        });

        it("rejects a field or an operation named like a JavaScript built-in", () => {
            const current = { _hid: "Content__his__x.1", title: "x" };
            for (const name of ["__proto__", "toString", "constructor"]) {
                expect(() => computeBulkPatch(schema, current, [{ field: name, operation: "set", value: { title: "HACK" } }])).toThrow("Unknown field");
            }
            const operation = "toString" as Parameters<typeof computeBulkPatch>[2][number]["operation"];
            expect(() => computeBulkPatch(schema, current, [{ field: "title", operation, value: "HACK" }])).toThrow("Unknown operation");
        });
    });

    it("resolves fields through document sub-fields", () => {
        const schema: ISchema = {
            address: ConfigurationGenerator.fields.fieldDocument({
                street: { ...ConfigurationGenerator.fields.fieldString(), name: "street" },
            }),
        };
        expect(resolveFieldAtPath(schema, ["address", "street"])?.name).toBe("street");
        expect(resolveFieldAtPath(schema, ["address", "nope"])).toBeUndefined();
        expect(resolveFieldAtPath(schema, ["__proto__"])).toBeUndefined();
        expect(resolveFieldAtPath(schema, ["address", "toString"])).toBeUndefined();
    });
});
