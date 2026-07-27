import type { IField, ISchema } from "herp-types";
import { describe, expect, it } from "vitest";
import { contextSchemaTree, flattenContextTree, matchesQuery } from "./contextTreeItems";

const BUNDLE = "Bundle.60225c7f7b6d3248e45a5f00";

function field(name: string, fieldType: string, extra: Record<string, unknown> = {}): IField {
    return {
        _hid: `f.${name}`,
        type: "field",
        bundle: BUNDLE,
        fieldType,
        name,
        label: name,
        ...extra,
    } as unknown as IField;
}

const stringTarget = field("target", "string");

describe("contextSchemaTree", () => {
    it("nests document and block fields as children with dot paths", () => {
        const schema: ISchema = {
            address: field("address", "document", {
                label: "Address",
                fields: {
                    city: field("city", "string", { label: "City" }),
                },
            }),
        };
        const tree = contextSchemaTree(schema, stringTarget);
        expect(tree).toHaveLength(1);
        expect(tree[0]).toMatchObject({ path: "address", label: "Address", caption: "address" });
        expect(tree[0].children).toHaveLength(1);
        expect(tree[0].children[0]).toMatchObject({ path: "address.city", label: "City", name: "city" });
    });

    it("labels rows with the field label, falling back to the name without caption", () => {
        const schema: ISchema = {
            n4: field("n4", "document", { label: "Fetch data", fields: {} }),
            plain: field("plain", "string", { label: "" }),
        };
        const tree = contextSchemaTree(schema, stringTarget);
        expect(tree[0]).toMatchObject({ label: "Fetch data", caption: "n4" });
        // Label equals name → no caption, the row is not doubled.
        expect(tree[1]).toMatchObject({ label: "plain", caption: undefined });
    });

    it("lifts a multiple's item children directly under the multiple (no extra segment)", () => {
        const schema: ISchema = {
            items: field("items", "multiple", {
                items: field("item", "document", {
                    fields: { total: field("total", "number") },
                }),
            }),
        };
        const tree = contextSchemaTree(schema, stringTarget);
        expect(tree[0].path).toBe("items");
        expect(tree[0].children.map((c) => c.path)).toEqual(["items.total"]);
    });

    it("marks incompatible fields disabled with a reason but keeps their children", () => {
        const schema: ISchema = {
            address: field("address", "document", {
                fields: { zip: field("zip", "number") },
            }),
        };
        const numberTarget = field("target", "number");
        const tree = contextSchemaTree(schema, numberTarget);
        expect(tree[0].disabled).toBe(true);
        expect(tree[0].reason).toContain("document");
        // The document itself is not insertable, its number leaf is.
        expect(tree[0].children[0]).toMatchObject({ path: "address.zip", disabled: false });
    });
});

describe("flattenContextTree / matchesQuery", () => {
    it("flattens depth-first and matches on full path or name", () => {
        const schema: ISchema = {
            customer: field("customer", "document", {
                fields: { email: field("email", "string") },
            }),
            quantity: field("quantity", "number"),
        };
        const flat = flattenContextTree(contextSchemaTree(schema, stringTarget));
        expect(flat.map((e) => e.path)).toEqual(["customer", "customer.email", "quantity"]);
        const email = flat[1];
        expect(matchesQuery(email, "nodes", "nodes:customer.em")).toBe(true);
        expect(matchesQuery(email, "nodes", "email")).toBe(true);
        expect(matchesQuery(email, "nodes", "zzz")).toBe(false);
        expect(matchesQuery(email, "nodes", "")).toBe(true);
    });
});
