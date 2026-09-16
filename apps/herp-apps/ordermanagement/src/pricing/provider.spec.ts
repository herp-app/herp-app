import { describe, expect, it } from "@jest/globals";
import { calculatedFromResponse, deviationPercent, providerOf } from "./provider.js";
import { eur } from "./types.js";

describe("provider contract", () => {
    it("names a provider only when the configuration does, with the default path", () => {
        expect(providerOf(undefined)).toBeUndefined();
        expect(providerOf({ providerApp: "" })).toBeUndefined();
        expect(providerOf({ providerApp: "calculator.his-print-service.de" })).toEqual({ app: "calculator.his-print-service.de", path: "/price-provider" });
        expect(providerOf({ providerApp: "x", providerPath: "prices" })).toEqual({ app: "x", path: "/prices" });
    });

    it("turns a provider answer into the calculated document, tiers sorted", () => {
        const now = new Date("2026-09-14T12:00:00.000Z");
        const calculated = calculatedFromResponse({
            tiers: [{ qty: 50, price: 1.5 }, { qty: 10, price: 2 }], providerRef: "Content__ordermanagement__calculationResult.r1",
            provider: "calculator.his-print-service.de", messages: [], inputHash: "abc",
        }, now);
        expect(calculated).toEqual({
            tiers: [{ qty: 10, price: eur(2) }, { qty: 50, price: eur(1.5) }],
            providerRef: "Content__ordermanagement__calculationResult.r1", provider: "calculator.his-print-service.de",
            calculatedAt: now.toISOString(), inputHash: "abc",
        });
    });

    it("measures the signed deviation of the set tiers from the calculated ones, the worst tier counting", () => {
        const set = [{ qty: 10, price: eur(2.2) }, { qty: 50, price: eur(1.5) }, { qty: 500, price: eur(1) }];
        const calculated = [{ qty: 10, price: eur(2) }, { qty: 50, price: eur(2) }];
        // 10 → +10 %, 50 → -25 %: a loss beats a margin.
        expect(deviationPercent(set, calculated)).toBe(-25);
        // Only margins: the largest one.
        expect(deviationPercent([{ qty: 10, price: eur(2.2) }, { qty: 50, price: eur(2.1) }], calculated)).toBe(10);
        expect(deviationPercent([{ qty: 10, price: eur(2) }], calculated)).toBe(0);
        expect(deviationPercent(set, [])).toBeUndefined();
        expect(deviationPercent(set, [{ qty: 7, price: eur(1) }])).toBeUndefined();
    });
});
