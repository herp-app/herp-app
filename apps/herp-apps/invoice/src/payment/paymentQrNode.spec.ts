import { describe, expect, it } from "@jest/globals";
import { paymentQrOf } from "./paymentQrNode.js";

/**
 * @file Specs of the node "paymentQr": which invoices get a GiroCode and what goes into it. It reads
 * the invoice alone: seller, payment terms and amount due are part of the invoice's document.
 */

const seller = {
    partyName: "Muster Druck GmbH",
    bankIban: "DE89370400440532013000",
    bankBic: "COBADEFFXXX",
};

const document = {
    seller,
    currency: "EUR",
    totals: { payableAmount: { amount: 119, unit: "EUR" }, grossTotal: { amount: 119, unit: "EUR" } },
    paymentTerms: { paymentMeans: "sepaCreditTransfer" },
};

const invoice = { invoiceNumber: "26-0042", invoiceType: "invoice", document };

/** The invoice with other values in its document. */
const withDocument = (values: Record<string, unknown>) => ({ ...invoice, document: { ...document, ...values } });

describe("paymentQrOf", () => {
    it("builds the code from the amount due, the seller's bank and the invoice number", () => {
        const result = paymentQrOf(invoice);
        expect(result.reason).toBeUndefined();
        expect(result.text.split("\n").slice(4)).toEqual(["COBADEFFXXX", "Muster Druck GmbH", "DE89370400440532013000", "EUR119.00", "", "", "26-0042"]);
    });

    it("takes the account holder before the seller's name", () => {
        const result = paymentQrOf(withDocument({ seller: { ...seller, bankAccountHolder: "Muster Treuhand KG" } }));
        expect(result.text.split("\n")[5]).toBe("Muster Treuhand KG");
    });

    it("takes a given remittance text instead of the invoice number", () => {
        const result = paymentQrOf(invoice, "Invoice 26-0042, customer 10234");
        expect(result.text.split("\n")[10]).toBe("Invoice 26-0042, customer 10234");
    });

    it("falls back to the gross total minus the prepaid amount without an amount due", () => {
        const result = paymentQrOf(withDocument({ totals: { grossTotal: { amount: 119, unit: "EUR" }, prepaidAmount: { amount: 19, unit: "EUR" } } }));
        expect(result.text.split("\n")[7]).toBe("EUR100.00");
    });

    it("gives no code for a credit note", () => {
        expect(paymentQrOf({ ...invoice, invoiceType: "creditNote" })).toEqual({ text: "", reason: "a credit note is not paid by the buyer" });
    });

    it("gives no code when the invoice is paid by direct debit, cash or card", () => {
        for (const means of ["sepaDirectDebit", "cash", "bankCard", "creditCard"]) {
            const result = paymentQrOf(withDocument({ paymentTerms: { paymentMeans: means } }));
            expect(result).toEqual({ text: "", reason: `the invoice is paid by ${means}` });
        }
    });

    it("gives a code when the payment means is not set", () => {
        expect(paymentQrOf(withDocument({ paymentTerms: undefined })).text).not.toBe("");
    });

    it("says so when the document has no seller", () => {
        expect(paymentQrOf(withDocument({ seller: undefined }))).toEqual({ text: "", reason: "no seller" });
    });

    it("passes on why the GiroCode refuses, for example a foreign currency", () => {
        const result = paymentQrOf(withDocument({ currency: "CHF", totals: { payableAmount: { amount: 119, unit: "CHF" } } }));
        expect(result).toEqual({ text: "", reason: "the currency is not EUR" });
    });
});
