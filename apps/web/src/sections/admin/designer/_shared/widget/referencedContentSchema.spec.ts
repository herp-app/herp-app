import type { IField, ISchema } from "herp-types";
import { describe, expect, it } from "vitest";
import { mergeReferencedSchemas, referencedTypesOf } from "./referencedContentSchema";

/**
 * @file Specs of the types whose records a reference field points at, for the pills of the widget
 * settings (`referencedContent`): one type of a reference or backwards reference, every type of a
 * referenceMultiple, and the merged fields of several types.
 */

const fieldOf = (values: Record<string, unknown>) => values as unknown as IField;

describe("referencedTypesOf", () => {
    it("names the type of a reference and of a backwards reference", () => {
        expect(referencedTypesOf(fieldOf({ fieldType: "reference", reference: { type: "Content__crm__persons" } }))).toEqual(["Content__crm__persons"]);
        expect(referencedTypesOf(fieldOf({ fieldType: "referenceBackwards", reference: { type: "Content__sales__orders", field: "x", fieldKey: "customer" } }))).toEqual(["Content__sales__orders"]);
    });

    it("names every type of a referenceMultiple once", () => {
        const field = fieldOf({ fieldType: "referenceMultiple", references: [
            { type: "Content__crm__persons" }, { type: "Content__sales__orders" }, { type: "Content__crm__persons" },
        ] });
        expect(referencedTypesOf(field)).toEqual(["Content__crm__persons", "Content__sales__orders"]);
    });

    it("names nothing for a referenceMultiple of any type and for other fields", () => {
        expect(referencedTypesOf(fieldOf({ fieldType: "referenceMultiple" }))).toEqual([]);
        expect(referencedTypesOf(fieldOf({ fieldType: "string" }))).toEqual([]);
        expect(referencedTypesOf(fieldOf({ fieldType: "reference" }))).toEqual([]);
    });
});

describe("mergeReferencedSchemas", () => {
    it("joins the fields of several types, the first type wins a name", () => {
        const persons = { name: { fieldType: "string", label: "Name" }, city: { fieldType: "string" } } as unknown as ISchema;
        const orders = { name: { fieldType: "string", label: "Order name" }, number: { fieldType: "string" } } as unknown as ISchema;
        const merged = mergeReferencedSchemas([persons, undefined, orders]);
        expect(Object.keys(merged ?? {})).toEqual(["name", "city", "number"]);
        expect(merged?.name).toBe(persons.name);
    });

    it("is undefined without any field", () => {
        expect(mergeReferencedSchemas([])).toBeUndefined();
        expect(mergeReferencedSchemas([undefined, {}])).toBeUndefined();
    });
});
