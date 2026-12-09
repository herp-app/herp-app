import { describe, expect, it } from "@jest/globals";
import { giroCode, isValidIban } from "./girocode.js";

/**
 * @file Specs of the GiroCode (EPC069-12 QR code for a SEPA credit transfer): the payload lines, the
 * cases without a code and the limits of the standard.
 */

const base = {
    beneficiary: "Muster Druck GmbH",
    iban: "DE89 3704 0044 0532 0130 00",
    bic: "COBADEFFXXX",
    amount: 1234.5,
    currency: "EUR",
    remittance: "RE-2026-0042",
};

describe("giroCode", () => {
    it("builds the eleven lines of version 002 with the amount in euro and cents", () => {
        const result = giroCode(base);
        expect(result.reason).toBeUndefined();
        expect(result.text.split("\n")).toEqual([
            "BCD", "002", "1", "SCT", "COBADEFFXXX", "Muster Druck GmbH", "DE89370400440532013000", "EUR1234.50", "", "", "RE-2026-0042",
        ]);
    });

    it("leaves the BIC empty when there is none, which version 002 allows", () => {
        const lines = giroCode({ ...base, bic: undefined }).text.split("\n");
        expect(lines[4]).toBe("");
    });

    it("drops a BIC that is not 8 or 11 characters instead of printing a code a bank refuses", () => {
        const lines = giroCode({ ...base, bic: "COBADE" }).text.split("\n");
        expect(lines[4]).toBe("");
    });

    it("rounds the amount to cents", () => {
        expect(giroCode({ ...base, amount: 10.005 }).text.split("\n")[7]).toBe("EUR10.01");
        expect(giroCode({ ...base, amount: 0.1 + 0.2 }).text.split("\n")[7]).toBe("EUR0.30");
    });

    it("cuts the beneficiary to 70 and the remittance to 140 characters", () => {
        const lines = giroCode({ ...base, beneficiary: "N".repeat(80), remittance: "R".repeat(150) }).text.split("\n");
        expect(lines[5]).toHaveLength(70);
        expect(lines[10]).toHaveLength(140);
    });

    it("keeps the payload within 331 bytes, also with multi-byte characters", () => {
        const text = giroCode({ ...base, beneficiary: "Ä".repeat(70), remittance: "Ü".repeat(140) }).text;
        expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(331);
    });

    it("gives no code when nothing is to pay", () => {
        expect(giroCode({ ...base, amount: 0 })).toEqual({ text: "", reason: "nothing to pay" });
        expect(giroCode({ ...base, amount: -5 })).toEqual({ text: "", reason: "nothing to pay" });
    });

    it("gives no code for another currency than euro", () => {
        expect(giroCode({ ...base, currency: "CHF" })).toEqual({ text: "", reason: "the currency is not EUR" });
    });

    it("gives no code without a valid IBAN or a beneficiary", () => {
        expect(giroCode({ ...base, iban: "" }).reason).toBe("the seller has no IBAN");
        expect(giroCode({ ...base, iban: "DE89370400440532013001" }).reason).toBe("the IBAN of the seller is not valid");
        expect(giroCode({ ...base, beneficiary: " " }).reason).toBe("the seller has no name");
    });

    it("gives no code for amounts above the limit of the standard", () => {
        expect(giroCode({ ...base, amount: 1_000_000_000 }).reason).toBe("the amount is above 999999999.99");
    });
});

describe("isValidIban", () => {
    it("checks the mod 97 check digits", () => {
        expect(isValidIban("DE89370400440532013000")).toBe(true);
        expect(isValidIban("DE89 3704 0044 0532 0130 00")).toBe(true);
        expect(isValidIban("GB82WEST12345698765432")).toBe(true);
        expect(isValidIban("DE89370400440532013001")).toBe(false);
        expect(isValidIban("DE")).toBe(false);
    });
});
