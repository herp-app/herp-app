import { describe, expect, it } from "@jest/globals";
import { articleUnitKey, formatQuantity, isSinglePrice, sortedTiers, unitSymbol } from "./tierText.js";

/**
 * @file Specs of what the price table display writes out: the tiers by quantity, when they are one
 * price from the first unit on, the quantity as people read it, and the unit of the article with its
 * symbol, from the record itself, a populated reference or the article read for the comparison.
 */

const eur = (amount: number) => ({ amount, unit: "EUR" });

describe("sortedTiers and isSinglePrice", () => {
    it("orders the tiers by quantity and leaves the input as it is", () => {
        const tiers = [{ qty: 100, price: eur(11) }, { qty: 1, price: eur(12.5) }];
        expect(sortedTiers(tiers).map((tier) => tier.qty)).toEqual([1, 100]);
        expect(tiers[0].qty).toBe(100);
    });

    it("is one price for one tier from the first unit on, and no single price for anything else", () => {
        expect(isSinglePrice([{ qty: 1, price: eur(12.5) }])).toBe(true);
        expect(isSinglePrice([{ qty: 0.5, price: eur(12.5) }])).toBe(true);
        expect(isSinglePrice([{ qty: 100, price: eur(11) }])).toBe(false);
        expect(isSinglePrice([{ qty: 1, price: eur(12.5) }, { qty: 100, price: eur(11) }])).toBe(false);
        expect(isSinglePrice([])).toBe(false);
    });
});

describe("formatQuantity", () => {
    it("writes the quantity the German way, without trailing zeros", () => {
        expect(formatQuantity(1)).toBe("1");
        expect(formatQuantity(1000)).toBe("1.000");
        expect(formatQuantity(2.5)).toBe("2,5");
        expect(formatQuantity(0.125)).toBe("0,125");
    });
});

describe("unitSymbol", () => {
    const schemaUnit = { items: { piece: { label: "Piece", symbol: "pc" }, sheet: { label: "Sheet", symbol: "Bg" }, box: "Box" } };

    it("takes the symbol of the unit field's item when the items are at hand", () => {
        expect(unitSymbol("sheet", schemaUnit)).toBe("Bg");
        expect(unitSymbol("piece", schemaUnit)).toBe("pc");
    });

    it("falls back to the symbol of the core's unit list, else to the key", () => {
        expect(unitSymbol("piece")).toBe("pc");
        expect(unitSymbol("m2")).toBe("m²");
        expect(unitSymbol("m3")).toBe("m³");
        expect(unitSymbol("kg")).toBe("kg");
        // An item without a symbol and a key of no list item are named by the key.
        expect(unitSymbol("box", schemaUnit)).toBe("box");
        expect(unitSymbol("pallet", schemaUnit)).toBe("pallet");
    });

    it("is none without a unit", () => {
        expect(unitSymbol(undefined)).toBeUndefined();
        expect(unitSymbol("")).toBeUndefined();
        expect(unitSymbol(7)).toBeUndefined();
    });
});

describe("articleUnitKey", () => {
    it("reads the record's own unit, then a populated variant or product, then the article read for the comparison", () => {
        expect(articleUnitKey({ unit: "m2", variant: { unit: "piece" } })).toBe("m2");
        expect(articleUnitKey({ variant: { _hid: "Content__masterdata__productVariant.1", unit: "piece" } })).toBe("piece");
        expect(articleUnitKey({ product: { unit: "kg" } })).toBe("kg");
        expect(articleUnitKey({ variant: "Content__masterdata__productVariant.1" }, { unit: "piece" })).toBe("piece");
    });

    it("is none when nothing names a unit", () => {
        expect(articleUnitKey(undefined)).toBeUndefined();
        expect(articleUnitKey({ unit: "" }, { unit: null })).toBeUndefined();
        expect(articleUnitKey({ variant: "Content__masterdata__productVariant.1" })).toBeUndefined();
    });
});
