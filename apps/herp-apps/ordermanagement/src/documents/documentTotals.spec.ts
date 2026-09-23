import { describe, expect, it } from "@jest/globals";
import type { IPositionForTotals } from "./documentTotals.js";
import { documentTotals, priceModeOf } from "./documentTotals.js";

describe("documentTotals", () => {

    const position = (total: number | undefined, rate: number | undefined, type?: string, hid?: string): IPositionForTotals => ({
        ...(hid ? { _hid: hid } : {}),
        ...(type ? { type } : {}),
        price: total === undefined ? {} : { totalPrice: { amount: total, unit: "EUR" } },
        ...(rate === undefined ? {} : { tax: { rate } }),
    });

    it("sums the example offer: 107.28 net, 19 % tax, 127.66 gross", () => {
        const totals = documentTotals([position(107.28, 0.19)]);

        expect(totals.netTotal).toEqual({ amount: 107.28, unit: "EUR" });
        expect(totals.taxTotals).toEqual([
            { rate: 0.19, net: { amount: 107.28, unit: "EUR" }, tax: { amount: 20.38, unit: "EUR" } },
        ]);
        expect(totals.grossTotal).toEqual({ amount: 127.66, unit: "EUR" });
    });

    it("counts primary and optional positions and leaves alternates out", () => {
        const totals = documentTotals([
            position(100, 0.19, "primary"),
            position(50, 0.19, "optional"),
            position(999, 0.19, "alternate"),
        ]);

        expect(totals.netTotal.amount).toBe(150);
        expect(totals.counted).toBe(2);
    });

    it("treats a position without a type as a plain line item", () => {
        expect(documentTotals([position(10, 0.19)]).counted).toBe(1);
    });

    it("computes tax per rate on that rate's net sum", () => {
        const totals = documentTotals([
            position(0.05, 0.19),
            position(0.05, 0.19),
            position(10, 0.07),
        ]);

        // 0.10 × 19 % = 0.019 → 0.02 once, not 0.01 + 0.01 from rounding each line.
        expect(totals.taxTotals).toEqual([
            { rate: 0.19, net: { amount: 0.1, unit: "EUR" }, tax: { amount: 0.02, unit: "EUR" } },
            { rate: 0.07, net: { amount: 10, unit: "EUR" }, tax: { amount: 0.7, unit: "EUR" } },
        ]);
        expect(totals.grossTotal.amount).toBe(10.82);
    });

    it("keeps a net-only position in the net sum without a tax line", () => {
        const totals = documentTotals([position(20, undefined), position(10, 0.19)]);

        expect(totals.netTotal.amount).toBe(30);
        expect(totals.taxTotals).toHaveLength(1);
        expect(totals.grossTotal.amount).toBe(31.9);
    });

    it("leaves an unpriced position out and says so instead of counting it as zero", () => {
        const totals = documentTotals([position(undefined, 0.19, "primary", "Content__om__inquiryPosition.7"), position(5, 0.19)]);

        expect(totals.netTotal.amount).toBe(5);
        expect(totals.warnings).toEqual([
            "Position Content__om__inquiryPosition.7 has no total price and is not part of the totals",
        ]);
    });

    it("leaves a deleted position out of the totals", () => {
        const totals = documentTotals([position(100, 0.19), { ...position(50, 0.19), deleted: true }]);

        expect(totals.netTotal).toEqual({ amount: 100, unit: "EUR" });
        expect(totals.counted).toBe(1);
        expect(totals.warnings).toEqual([]);
    });

    it("yields zero totals for an empty document", () => {
        expect(documentTotals([])).toEqual({
            priceMode: "net",
            positions: [],
            netTotal: { amount: 0, unit: "EUR" },
            taxTotals: [],
            grossTotal: { amount: 0, unit: "EUR" },
            counted: 0,
            warnings: [],
        });
    });
});

describe("display prices", () => {

    const position = (unit: number, total: number, rate: number | undefined, type = "primary") => ({
        _hid: `P.${type}`,
        type,
        price: { unitPrice: { amount: unit, unit: "EUR" }, totalPrice: { amount: total, unit: "EUR" } },
        ...(rate === undefined ? {} : { tax: { rate } }),
    });

    it("shows a private customer gross prices, the totals unchanged", () => {
        const totals = documentTotals([position(17.88, 107.28, 0.19)], "gross");

        expect(totals.positions[0]?.display).toEqual({
            unitPrice: { amount: 21.28, unit: "EUR" },
            totalPrice: { amount: 127.66, unit: "EUR" },
            priceMode: "gross",
            counted: true,
        });
        expect(totals.netTotal.amount).toBe(107.28);
        expect(totals.grossTotal.amount).toBe(127.66);
    });

    it("shows a business net prices", () => {
        const totals = documentTotals([position(17.88, 107.28, 0.19)], "net");

        expect(totals.positions[0]?.display.unitPrice).toEqual({ amount: 17.88, unit: "EUR" });
        expect(totals.positions[0]?.display.priceMode).toBe("net");
    });

    it("keeps every position field for the template, and marks what is not summed", () => {
        const totals = documentTotals([{ ...position(5, 5, 0.19, "alternate"), notes: "instead of 001" }], "net");

        expect(totals.positions[0]).toEqual(expect.objectContaining({ notes: "instead of 001", type: "alternate" }));
        expect(totals.positions[0]?.display.counted).toBe(false);
    });

    it("states no mode on a position taxed at 0 %, where net and gross are the same", () => {
        const totals = documentTotals([position(10, 10, 0)], "gross");

        expect(totals.positions[0]?.display).toEqual(expect.objectContaining({ totalPrice: { amount: 10, unit: "EUR" }, priceMode: "" }));
        // Nothing to say is not something to warn about.
        expect(totals.warnings).toEqual([]);
    });

    it("shows a position without tax net even for a private customer, and says so", () => {
        const totals = documentTotals([position(10, 10, undefined)], "gross");

        expect(totals.positions[0]?.display).toEqual(expect.objectContaining({ unitPrice: { amount: 10, unit: "EUR" }, priceMode: "net" }));
        expect(totals.warnings).toEqual(["Position P.primary has no tax — its prices are shown net"]);
    });
});

describe("priceModeOf", () => {

    it("reads a customer record, an existing customer and a new customer's details", () => {
        expect(priceModeOf({ type: "business" })).toBe("net");
        expect(priceModeOf({ existingCustomer: { type: "business" } })).toBe("net");
        expect(priceModeOf({ customerDetails: { type: "private" } })).toBe("gross");
    });

    it("takes an unknown reader for a private person", () => {
        expect(priceModeOf(undefined)).toBe("gross");
        expect(priceModeOf({ existingCustomer: "Content__masterdata__customers.1" })).toBe("gross");
    });
});
