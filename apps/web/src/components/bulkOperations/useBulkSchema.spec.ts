import { describe, expect, it } from "vitest";
import type { ISchema } from "herp-types";
import { buildBulkSchemaInfo } from "./useBulkSchema";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

/** Minimal bulk schema the way BulkOperationFormSchema serves it. */
function bulkSchema(): ISchema {
    const stringField = (name: string, label: string) => ({
        type: "field" as const, bundle: BUNDLE, fieldType: "string", name, label, optional: true,
    });
    return {
        operations: {
            type: "field", bundle: BUNDLE, fieldType: "multiple", name: "operations", label: "Operations",
            items: {
                type: "field", bundle: BUNDLE, fieldType: "block", name: "operation", label: "Operation",
                fields: {
                    title: {
                        type: "field", bundle: BUNDLE, fieldType: "block", name: "title", label: "Title",
                        fields: {
                            set: stringField("set", "Set"),
                            append: stringField("append", "Append"),
                            clear: { type: "field", bundle: BUNDLE, fieldType: "boolean", name: "clear", label: "Clear", optional: true },
                        },
                    },
                    "address/street": {
                        type: "field", bundle: BUNDLE, fieldType: "block", name: "address/street", label: "{{t(Address)}} - {{t(Street)}}",
                        fields: {
                            set: stringField("set", "Set"),
                        },
                    },
                },
            },
        } as unknown as ISchema[string],
    };
}

describe("buildBulkSchemaInfo", () => {
    it("lists the offered fields with their group and inner type", () => {
        const info = buildBulkSchemaInfo(bulkSchema());
        expect(info.fieldOptions.map(o => o.path)).toEqual(["title", "address/street"]);
        expect(info.fieldOptions[0]).toMatchObject({ label: "Title", group: "", fieldType: "string" });
        expect(info.fieldOptions[1]).toMatchObject({ label: "Address - Street", group: "Address" });
    });

    it("offers the block's operations with their value shape", () => {
        const info = buildBulkSchemaInfo(bulkSchema());
        expect(info.getOperationsForField("title").map(o => [o.key, o.valueShape])).toEqual([
            ["set", "same-type"], ["append", "same-type"], ["clear", "none"],
        ]);
        expect(info.getOperationsForField("nope")).toEqual([]);
    });

    it("hands out the operation's value field", () => {
        const info = buildBulkSchemaInfo(bulkSchema());
        expect(info.getValueField("title", "append")?.fieldType).toBe("string");
        expect(info.getValueField("title", "nope")).toBeUndefined();
    });

    it("is empty without a schema", () => {
        expect(buildBulkSchemaInfo(undefined).fieldOptions).toEqual([]);
    });
});
