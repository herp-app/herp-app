import { describe, expect, it } from "@jest/globals";
import type { IField, ISchema } from "herp-types";
import { readOutputSchema, toJsonSchema } from "./outputSchema.js";

/**
 * @file Specs of the output schema: which config values mean "plain text", and how herp fields map
 * onto JSON Schema (descriptions, required, enumerations, nesting).
 */

const field = (name: string, fieldType: string, extra: Partial<IField> = {}): IField =>
    ({ _hid: `Field.${name}`, type: "field", bundle: "Bundle.x", name, label: name, fieldType, ...extra }) as IField;

describe("readOutputSchema", () => {

    it("reads an empty value as a plain text answer", () => {
        expect(readOutputSchema(undefined)).toBeUndefined();
        expect(readOutputSchema({})).toBeUndefined();
    });

    it("reads a plain field map", () => {
        const schema = { customer: field("customer", "string") };

        expect(readOutputSchema(schema)).toEqual(schema);
    });

    it("refuses an unreadable value", () => {
        expect(() => readOutputSchema("customer")).toThrow("The output schema is unreadable");
    });
});

describe("toJsonSchema", () => {

    it("maps fields, descriptions and required", () => {
        const schema: ISchema = {
            customer: field("customer", "string", { description: "The customer's company name" }),
            amount: field("amount", "number", { optional: true, options: { min: 0 } }),
            urgent: field("urgent", "boolean"),
        };

        expect(toJsonSchema(schema)).toEqual({
            type: "object",
            properties: {
                customer: { type: "string", description: "The customer's company name" },
                amount: { type: "number", description: "amount", minimum: 0 },
                urgent: { type: "boolean", description: "urgent" },
            },
            required: ["customer", "urgent"],
            additionalProperties: false,
        });
    });

    it("lists the keys of an enumeration with their labels", () => {
        const schema = { kind: field("kind", "enumeration", { label: "Kind", items: { order: "Order", inquiry: "Inquiry" } }) };

        expect(toJsonSchema(schema).properties).toEqual({
            kind: { type: "string", enum: ["order", "inquiry"], description: "Kind. One of: order (Order), inquiry (Inquiry)" },
        });
    });

    it("nests documents and lists", () => {
        const position = field("position", "document", {
            fields: { article: field("article", "string"), quantity: field("quantity", "number", { optional: true }) },
        });
        const schema = { positions: field("positions", "multiple", { items: position, options: { min: 1 } }) };

        expect(toJsonSchema(schema).properties).toEqual({
            positions: {
                type: "array",
                description: "positions",
                minItems: 1,
                items: {
                    type: "object",
                    description: "position",
                    properties: {
                        article: { type: "string", description: "article" },
                        quantity: { type: "number", description: "quantity" },
                    },
                    required: ["article"],
                    additionalProperties: false,
                },
            },
        });
    });
});
