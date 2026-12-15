import { describe, expect, it } from "@jest/globals";
import { buildCii, checkInvoice } from "../einvoice/index.js";
import { eInvoiceOf, invoiceFromRecords, profileFor } from "./invoiceFromRecords.js";

/**
 * @file Specs of the mapping from an invoice record to the e-invoice model, and of the profile choice.
 * Everything the e-invoice states comes from the invoice's document (`document`: seller, buyer, lines,
 * charges, VAT breakdown, totals), only number, type and date from the invoice itself. The domestic
 * invoice runs through the checker and the CII builder, so a mapping gap shows up as a broken rule.
 */

const eur = (amount: number) => ({ amount, unit: "EUR" });

const seller: Record<string, unknown> = {
    partyName: "Print & Paper GmbH",
    partyAddressLine1: "Werkstraße 5",
    partyPostalCode: "86381",
    partyCity: "Krumbach",
    partyCountryCode: "DE",
    partyVatId: "DE123456789",
    sellerTaxNumber: "151/815/08156",
    sellerRegistrationId: "HRB 12345",
    sellerLegalInfo: "Register court Memmingen, managing director Erika Muster",
    partyContactName: "Max Beispiel",
    partyPhone: "+49 8282 1234",
    partyEmail: "billing@print-paper.example",
    bankIban: "DE02720518400000123456",
    bankBic: "BYLADEM1GZK",
    sepaCreditorId: "DE98ZZZ09999999999",
};

function domestic(): Record<string, unknown> {
    return {
        invoiceNumber: "R-2026-0042",
        invoiceType: "invoice",
        invoiceDate: "2026-12-07",
        document: {
        seller,
        serviceDate: "2026-12-03",
        dueDate: "2026-12-21",
        currency: "EUR",
        priceMode: "net",
        customerOrderNumber: "PO-77",
        deliveryNoteNumbers: "LS-501, LS-502",
        buyer: {
            partyName: "Muster Druck AG",
            partyAddressLine1: "Hauptstraße 1",
            partyPostalCode: "10115",
            partyCity: "Berlin",
            partyCountryCode: "DE",
            partyCustomerNumber: "K-1001",
            partyEmail: "invoices@muster-druck.example",
        },
        paymentTerms: {
            paymentMeans: "sepaCreditTransfer",
            paymentTermsText: "Payable within 14 days without deduction.",
            paymentDiscounts: [{ discountDays: 7, discountPercent: 0.02 }],
        },
        charges: [{ chargeKind: "charge", chargeReason: "Postage", chargeAmount: eur(20), vatCategory: "S", vatRate: 0.19 }],
        totals: { lineTotal: eur(1100), chargeTotal: eur(20), netTotal: eur(1120), taxTotal: eur(200.8), grossTotal: eur(1320.8), payableAmount: eur(1320.8) },
        taxBreakdown: [
            { vatCategory: "S", vatRate: 0.19, breakdownTaxable: eur(1020), breakdownTax: eur(193.8) },
            { vatCategory: "S", vatRate: 0.07, breakdownTaxable: eur(100), breakdownTax: eur(7) },
        ],
        lines: [
            {
                positionNumber: 2, itemName: "Booklet", sku: "B-12", quantity: 10, unit: "piece", priceBase: 1, unitPrice: 10,
                lineNet: eur(100), positionTax: { vatCategory: "S", vatRate: 0.07, taxKey: "7%" },
            },
            {
                positionNumber: 1, itemName: "Labels 60 x 127 mm", sku: "4711", quantity: 1500, unit: "piece", priceBase: 1000, unitPrice: 600,
                lineDiscounts: [{ lineDiscountReason: "Discount", lineDiscountPercent: 0.1, lineDiscountAmount: eur(90) }],
                lineNet: eur(810), positionTax: { vatCategory: "S", vatRate: 0.19, taxKey: "19%" },
            },
            {
                positionNumber: 3, itemName: "Proof copy", quantity: 2, unit: "piece", unitCode: "C62", unitPrice: 95,
                lineNet: eur(190), positionTax: { vatCategory: "S", vatRate: 0.19 },
            },
        ],
        },
    };
}

/** The document of an invoice record, to change what a case needs. */
function documentOf(record: Record<string, unknown>): Record<string, unknown> {
    return record.document as Record<string, unknown>;
}

/** The totals of an invoice record's document. */
function totalsOf(record: Record<string, unknown>): Record<string, unknown> {
    return documentOf(record).totals as Record<string, unknown>;
}

describe("invoiceFromRecords", () => {
    it("maps a domestic invoice that passes the checker and builds", () => {
        const { invoice, findings } = invoiceFromRecords(domestic(), "en16931");
        expect(findings).toEqual([]);
        expect(checkInvoice(invoice, "en16931").filter((finding) => finding.severity === "error")).toEqual([]);
        expect(buildCii(invoice, { profile: "en16931" })).toContain("<ram:ID>R-2026-0042</ram:ID>");
    });

    it("takes the header fields, seller and buyer", () => {
        const { invoice } = invoiceFromRecords(domestic(), "en16931");
        expect(invoice).toMatchObject({
            number: "R-2026-0042", issueDate: "2026-12-07", typeCode: "380", currency: "EUR", dueDate: "2026-12-21",
            orderReference: "PO-77", despatchAdviceReference: "LS-501",
        });
        expect(invoice.seller).toMatchObject({
            name: "Print & Paper GmbH", vatId: "DE123456789", taxNumber: "151/815/08156", legalRegistrationId: { id: "HRB 12345" },
            electronicAddress: { address: "billing@print-paper.example", schemeId: "EM" },
            address: { line1: "Werkstraße 5", postCode: "86381", city: "Krumbach", countryCode: "DE" },
            contact: { name: "Max Beispiel", phone: "+49 8282 1234", email: "billing@print-paper.example" },
        });
        expect(invoice.buyer).toMatchObject({
            name: "Muster Druck AG", identifier: { id: "K-1001" }, electronicAddress: { address: "invoices@muster-druck.example", schemeId: "EM" },
            address: { line1: "Hauptstraße 1", postCode: "10115", city: "Berlin", countryCode: "DE" },
        });
        expect(invoice.delivery?.date).toBe("2026-12-03");
    });

    it("sorts the lines by position number, turns fractions into percent and keeps the price base", () => {
        const { invoice } = invoiceFromRecords(domestic(), "en16931");
        expect(invoice.lines.map((line) => line.id)).toEqual(["1", "2", "3"]);
        expect(invoice.lines[0]).toMatchObject({
            quantity: 1500, unitCode: "H87", netAmount: 810, vatCategory: "S", vatRate: 19,
            price: { netPrice: 600, baseQuantity: 1000 }, allowances: [{ amount: 90, baseAmount: 900, percent: 10, reason: "Discount" }],
            item: { name: "Labels 60 x 127 mm", sellerId: "4711" },
        });
        expect(invoice.lines[2].unitCode).toBe("C62");
        expect(invoice.vatBreakdown).toEqual([
            { category: "S", rate: 19, taxableAmount: 1020, taxAmount: 193.8 },
            { category: "S", rate: 7, taxableAmount: 100, taxAmount: 7 },
        ]);
        expect(invoice.charges).toEqual([{ amount: 20, vatCategory: "S", vatRate: 19, reason: "Postage" }]);
    });

    it("leaves the percent of a line discount out when it does not match the amount", () => {
        const record = domestic();
        const positions = documentOf(record).lines as Array<Record<string, unknown>>;
        positions[1] = { ...positions[1], lineDiscounts: [{ lineDiscountPercent: 0.5, lineDiscountAmount: eur(90) }] };
        const { invoice } = invoiceFromRecords(record, "en16931");
        expect(invoice.lines[0].allowances).toEqual([{ amount: 90 }]);
    });

    it("writes the payment terms with the Skonto line and pays to the seller's account", () => {
        const { invoice } = invoiceFromRecords(domestic(), "en16931");
        expect(invoice.paymentTermsText).toBe("Payable within 14 days without deduction.\n#SKONTO#TAGE=7#PROZENT=2.00#\n");
        expect(invoice.paymentInstructions).toEqual({
            meansCode: "58", remittanceInformation: "R-2026-0042",
            creditTransfers: [{ iban: "DE02720518400000123456", accountName: "Print & Paper GmbH", bic: "BYLADEM1GZK" }],
        });
    });

    it("maps a direct debit with mandate, creditor id and debited account", () => {
        const record = domestic();
        documentOf(record).paymentTerms = { paymentMeans: "sepaDirectDebit", mandateReference: "M-77", debitedAccount: "DE89370400440532013000" };
        const { invoice } = invoiceFromRecords(record, "en16931");
        expect(invoice.paymentInstructions).toMatchObject({
            meansCode: "59",
            directDebit: { mandateReference: "M-77", creditorId: "DE98ZZZ09999999999", debitedIban: "DE89370400440532013000" },
        });
    });

    it("states a credit note stored with negative amounts with positive ones and names the preceding invoice", () => {
        const record = domestic();
        record.invoiceType = "creditNote";
        const document = documentOf(record);
        document.precedingInvoice = { precedingInvoiceNumber: "R-2026-0040", precedingInvoiceDate: "2026-12-01" };
        document.charges = [];
        document.totals = { lineTotal: eur(-100), netTotal: eur(-100), taxTotal: eur(-7), grossTotal: eur(-107), payableAmount: eur(-107) };
        document.taxBreakdown = [{ vatCategory: "S", vatRate: 0.07, breakdownTaxable: eur(-100), breakdownTax: eur(-7) }];
        document.lines = [{
            positionNumber: 1, itemName: "Booklet", quantity: -10, unit: "piece", unitPrice: 10, lineNet: eur(-100),
            positionTax: { vatCategory: "S", vatRate: 0.07 },
        }];
        const { invoice } = invoiceFromRecords(record, "en16931");
        expect(invoice.typeCode).toBe("381");
        expect(invoice.precedingInvoices).toEqual([{ number: "R-2026-0040", issueDate: "2026-12-01" }]);
        expect(invoice.totals).toMatchObject({ lineTotal: 100, taxBasisTotal: 100, taxTotal: 7, grandTotal: 107, duePayableAmount: 107 });
        expect(invoice.lines[0]).toMatchObject({ quantity: 10, netAmount: 100, price: { netPrice: 10 } });
        expect(invoice.vatBreakdown[0]).toMatchObject({ taxableAmount: 100, taxAmount: 7 });
        expect(checkInvoice(invoice, "en16931").filter((finding) => finding.severity === "error")).toEqual([]);
    });

    it("delivers an intra-community supply to the buyer's address when no other is given", () => {
        const record = domestic();
        const document = documentOf(record);
        document.buyer = { partyName: "Bus Fabrique SAS", partyAddressLine1: "1 Rue de l'Usine", partyPostalCode: "67000", partyCity: "Strasbourg", partyCountryCode: "FR", partyVatId: "FR40123456824", partyEmail: "ap@bus.example" };
        document.charges = [];
        document.taxBreakdown = [{ vatCategory: "K", vatRate: 0, breakdownTaxable: eur(1100), breakdownTax: eur(0), exemptionReason: "Tax-free intra-community supply", exemptionCode: "VATEX-EU-IC" }];
        document.totals = { lineTotal: eur(1100), netTotal: eur(1100), taxTotal: eur(0), grossTotal: eur(1100), payableAmount: eur(1100) };
        document.lines = (document.lines as Array<Record<string, unknown>>).map((position) => ({ ...position, positionTax: { vatCategory: "K", vatRate: 0 } }));
        const { invoice } = invoiceFromRecords(record, "en16931");
        expect(invoice.delivery).toEqual({ date: "2026-12-03", address: { line1: "1 Rue de l'Usine", postCode: "67000", city: "Strasbourg", countryCode: "FR" } });
        expect(checkInvoice(invoice, "en16931").filter((finding) => finding.severity === "error")).toEqual([]);
    });

    it("gives category O a rate of 0 in XRechnung and none in EN 16931", () => {
        const record = domestic();
        documentOf(record).taxBreakdown = [{ vatCategory: "O", breakdownTaxable: eur(1120), breakdownTax: eur(0), exemptionReason: "Not subject to VAT" }];
        expect(invoiceFromRecords(record, "xrechnung").invoice.vatBreakdown[0].rate).toBe(0);
        expect(invoiceFromRecords(record, "en16931").invoice.vatBreakdown[0].rate).toBeUndefined();
    });

    it("reports an unknown unit as an error finding instead of guessing", () => {
        const record = domestic();
        documentOf(record).lines = [{ positionNumber: 1, itemName: "Thing", quantity: 1, unit: "bucket", unitPrice: 1, lineNet: eur(1), positionTax: { vatCategory: "S", vatRate: 0.19 } }];
        const { findings } = invoiceFromRecords(record, "en16931");
        expect(findings).toEqual([expect.objectContaining({ rule: "HERP-UNIT", severity: "error", path: "lines[0].unitCode" })]);
    });

    it("reads nothing but the document: an invoice without one states nothing", () => {
        const { invoice } = invoiceFromRecords({ invoiceNumber: "R-1", invoiceType: "invoice", invoiceDate: "2026-12-07", lineTotal: eur(5) }, "en16931");
        expect(invoice.lines).toEqual([]);
        expect(invoice.totals.lineTotal).toBe(0);
    });
});

describe("profileFor", () => {
    it("takes XRechnung for a Leitweg-ID and EN 16931 otherwise", () => {
        expect(profileFor("auto", "04011000-12345-03")).toBe("xrechnung");
        expect(profileFor("auto", "991-01234-44")).toBe("xrechnung");
        expect(profileFor("auto", "PO-77")).toBe("en16931");
        expect(profileFor("auto", undefined)).toBe("en16931");
        expect(profileFor("xrechnung", undefined)).toBe("xrechnung");
        expect(profileFor("en16931", "04011000-12345-03")).toBe("en16931");
    });
});

describe("eInvoiceOf", () => {
    it("builds XML, XMP and the attachment of a valid invoice and lists its warnings as checks", () => {
        const result = eInvoiceOf(domestic(), "auto");
        expect(result.valid).toBe(true);
        expect(result.profile).toBe("en16931");
        expect(result.filename).toBe("factur-x.xml");
        expect(result.xml).toContain("CrossIndustryInvoice");
        expect(result.xmp).toContain("rdf:about=\"\"");
        expect(result.attachments).toEqual([expect.objectContaining({ filename: "factur-x.xml", mimeType: "text/xml", relationship: "Alternative" })]);
        expect(result.checks.every((check) => check.checkSeverity === "warning")).toBe(true);
    });

    it("is not valid without a seller in its document and says so", () => {
        const record = domestic();
        delete documentOf(record).seller;
        const result = eInvoiceOf(record, "auto");
        expect(result.valid).toBe(false);
        expect(result.xml).toBe("");
        // The seller data sits on the tenant: the finding says where an administrator fills it in.
        expect(result.checks).toContainEqual({ checkRule: "HERP-SELLER", checkSeverity: "error", checkMessage: "The tenant has no seller data: an administrator fills it in under Invoices > Seller" });
    });

    it("is not valid when a rule breaks, and keeps the finding", () => {
        const record = domestic();
        totalsOf(record).grossTotal = eur(9999);
        const result = eInvoiceOf(record, "auto");
        expect(result.valid).toBe(false);
        expect(result.checks.some((check) => check.checkSeverity === "error" && check.checkRule.startsWith("BR-CO"))).toBe(true);
    });
});
