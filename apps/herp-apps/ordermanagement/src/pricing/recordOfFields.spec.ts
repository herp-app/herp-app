import { describe, expect, it } from "@jest/globals";
import { documentOfFields, recordOfFields } from "../widgets/priceFormat.js";

describe("recordOfFields", () => {
    it("composes the record from every field state, the leaves winning over a container's stale value", () => {
        // The store updates a leaf's state when the user types, but not the document above it.
        const fields = {
            product: { value: "Content__masterdata__product.p1" },
            variationValues: { value: { material: "old" } },
            "variationValues.material": { value: "Content__masterdata__productVariant.m2" },
            "specificationValues.breite": { value: { amount: 500, unit: "mm" } },
            "specificationValues.laenge": { value: { amount: 300, unit: "mm" } },
            "specificationValues.laenge.amount": { value: 300 },
            "specificationValues.laenge.unit": { value: "mm" },
            "prices": { value: [] },
            "prices.0.qty": { value: 10 },
            "prices.0.price": { value: undefined },
            notes: { value: undefined },
        };
        const record = recordOfFields(fields);
        expect(record).toEqual({
            product: "Content__masterdata__product.p1",
            variationValues: { material: "Content__masterdata__productVariant.m2" },
            specificationValues: { breite: { amount: 500, unit: "mm" }, laenge: { amount: 300, unit: "mm" } },
            prices: [{ qty: 10 }],
        });
        expect(documentOfFields(fields, "variationValues")).toEqual({ material: "Content__masterdata__productVariant.m2" });
        expect(documentOfFields(fields, "product")).toBeUndefined();
        expect(documentOfFields(fields, "missing")).toBeUndefined();
    });
});
