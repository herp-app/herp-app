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

    it("writes the leaves into copies, never into the store's frozen values", () => {
        // The form store freezes its values; a container state's array or object must not be
        // taken by reference, or the first leaf below it throws "0 is read-only".
        const tiers = Object.freeze([Object.freeze({ qty: 1, price: { amount: 5, unit: "EUR" } })]);
        const priceTable = Object.freeze({ tiers, origin: "manual", calculated: Object.freeze({ tiers: Object.freeze([]) }) });
        const fields = {
            priceTable: { value: priceTable },
            "priceTable.tiers": { value: tiers },
            "priceTable.tiers.0.qty": { value: 10 },
            "priceTable.calculated.tiers.0": { value: { qty: 1, price: { amount: 7, unit: "EUR" } } },
        };
        expect(recordOfFields(fields)).toEqual({
            priceTable: { tiers: [{ qty: 10, price: { amount: 5, unit: "EUR" } }], origin: "manual", calculated: { tiers: [{ qty: 1, price: { amount: 7, unit: "EUR" } }] } },
        });
        expect(Object.isFrozen(tiers)).toBe(true);
        expect(tiers[0].qty).toBe(1);
    });
});
