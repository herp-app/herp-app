import { describe, expect, it } from "@jest/globals";
import { lookupTaxRate, taxDocument, taxSchemeOf } from "./tax.js";
import type { TaxRate } from "./types.js";

describe("taxSchemeOf", () => {
    it("takes Germany and a missing country for domestic", () => {
        expect(taxSchemeOf({ country: "DE" })).toBe("domestic");
        expect(taxSchemeOf({})).toBe("domestic");
        expect(taxSchemeOf({ country: null, type: "business", vatId: "DE123" })).toBe("domestic");
    });

    it("gives an EU business with a VAT id the reverse charge scheme", () => {
        expect(taxSchemeOf({ country: "ES", type: "business", vatId: "ESB12345678" })).toBe("euB2b");
        expect(taxSchemeOf({ country: "es", type: "business", vatId: " ESB1 " })).toBe("euB2b");
    });

    it("treats an EU customer without a VAT id, or a private one, as a consumer", () => {
        expect(taxSchemeOf({ country: "ES", type: "business" })).toBe("euB2c");
        expect(taxSchemeOf({ country: "ES", type: "business", vatId: "  " })).toBe("euB2c");
        expect(taxSchemeOf({ country: "FR", type: "private", vatId: "FR123" })).toBe("euB2c");
    });

    it("sends everyone else to the third country scheme, VAT id or not", () => {
        expect(taxSchemeOf({ country: "CH", type: "business", vatId: "CHE-123" })).toBe("thirdCountry");
        expect(taxSchemeOf({ country: "US" })).toBe("thirdCountry");
        expect(taxSchemeOf({ country: "GB", type: "private" })).toBe("thirdCountry");
    });
});

describe("lookupTaxRate", () => {
    const CLASS = "Content__masterdata__taxes.standard";
    const OTHER = "Content__masterdata__taxes.reduced";
    const rates: Array<TaxRate> = [
        { _hid: "r1", taxClass: CLASS, taxScheme: "domestic", validFrom: "2020-01-01", rate: 0.19, taxKey: "19%" },
        { _hid: "r2", taxClass: CLASS, taxScheme: "domestic", validFrom: "2027-01-01", rate: 0.2, taxKey: "20%" },
        { _hid: "r3", taxClass: OTHER, taxScheme: "domestic", validFrom: "2020-01-01", rate: 0.07, taxKey: "7%" },
        { _hid: "r4", taxScheme: "euB2b", validFrom: "2020-01-01", rate: 0, taxKey: "EU0" },
        { _hid: "r5", taxClass: OTHER, taxScheme: "euB2b", validFrom: "2020-01-01", rate: 0.01, taxKey: "odd" },
    ];
    const day = new Date("2026-09-23T00:00:00Z");

    it("picks the row of the class and scheme with the latest valid-from not after the date", () => {
        expect(lookupTaxRate(rates, CLASS, "domestic", day)?.taxKey).toBe("19%");
        expect(lookupTaxRate(rates, CLASS, "domestic", new Date("2027-03-01T00:00:00Z"))?.taxKey).toBe("20%");
    });

    it("falls back to a row without a class, which applies to every class", () => {
        expect(lookupTaxRate(rates, CLASS, "euB2b", day)?.taxKey).toBe("EU0");
        expect(lookupTaxRate(rates, undefined, "euB2b", day)?.taxKey).toBe("EU0");
    });

    it("prefers the row naming the class over the one for every class", () => {
        expect(lookupTaxRate(rates, OTHER, "euB2b", day)?.taxKey).toBe("odd");
    });

    it("finds nothing for a scheme the matrix does not cover, and never a class row for another class", () => {
        expect(lookupTaxRate(rates, CLASS, "thirdCountry", day)).toBeUndefined();
        expect(lookupTaxRate(rates, undefined, "domestic", day)).toBeUndefined();
    });

    it("records the article's class on a tax taken from a row for every class", () => {
        expect(taxDocument(rates[3], 100, CLASS)).toMatchObject({ taxClass: CLASS, taxScheme: "euB2b", rate: 0, taxKey: "EU0", amount: { amount: 0 } });
    });
});
