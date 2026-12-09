import { describe, expect, it } from "@jest/globals";
import { checkInvoice } from "./check.js";
import {
    creditNote,
    domestic19,
    EINVOICE_FIXTURES,
    exportOutsideEu,
    grossPrices,
    intraCommunitySupply,
    mixedRatesWithFreight,
    skontoInvoice,
    xrechnungPublicBuyer,
    zeroRatePhotovoltaic,
} from "./fixtures/index.js";
import type { EInvoiceProfile, IEInvoice, IEInvoiceFinding } from "./model.js";

/**
 * @file Specs for the EN 16931 and XRechnung business rule checker: every fixture passes, and deliberately
 * broken invoices produce the expected rule ids.
 */

function changed(invoice: IEInvoice, change: (copy: IEInvoice) => void): IEInvoice {
    const copy = structuredClone(invoice);
    change(copy);
    return copy;
}

function errorRules(invoice: IEInvoice, profile: EInvoiceProfile = "en16931"): string[] {
    return checkInvoice(invoice, profile).filter((finding) => finding.severity === "error").map((finding) => finding.rule);
}

function warningRules(invoice: IEInvoice, profile: EInvoiceProfile = "en16931"): string[] {
    return checkInvoice(invoice, profile).filter((finding) => finding.severity === "warning").map((finding) => finding.rule);
}

function finding(invoice: IEInvoice, rule: string, profile: EInvoiceProfile = "en16931"): IEInvoiceFinding | undefined {
    return checkInvoice(invoice, profile).find((entry) => entry.rule === rule);
}

describe("checkInvoice on the fixtures", () => {
    for (const fixture of EINVOICE_FIXTURES) {
        for (const profile of fixture.profiles) {
            it(`finds no errors and only the expected warnings in ${fixture.name} (${profile})`, () => {
                const findings = checkInvoice(fixture.invoice, profile);
                expect(findings.filter((entry) => entry.severity === "error")).toEqual([]);
                expect(findings.filter((entry) => entry.severity === "warning").map((entry) => entry.rule)).toEqual(fixture.expectedWarnings?.[profile] ?? []);
            });
        }
    }

    it("does not apply the XRechnung rules to the EN 16931 profile", () => {
        expect(errorRules(domestic19, "en16931")).toEqual([]);
        expect(errorRules(domestic19, "xrechnung")).toContain("BR-DE-15");
    });
});

describe("header and parties", () => {
    it("needs number, issue date, currency and the names of seller and buyer", () => {
        const broken = changed(domestic19, (copy) => {
            copy.number = " ";
            copy.currency = "";
            copy.seller.name = "";
            copy.buyer.name = "";
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-02", "BR-05", "BR-06", "BR-07"]));
    });

    it("needs an issue date and ISO dates everywhere", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.issueDate = ""; }))).toContain("BR-03");
        expect(finding(changed(domestic19, (copy) => { copy.issueDate = "07.12.2026"; }), "HERP-DATE")?.path).toBe("issueDate");
        expect(finding(changed(domestic19, (copy) => { copy.dueDate = "2026-02-30"; }), "HERP-DATE")?.path).toBe("dueDate");
        expect(finding(changed(creditNote, (copy) => { copy.precedingInvoices = [{ number: "RE-1", issueDate: "2026-1-7" }]; }), "HERP-DATE")?.path).toBe("precedingInvoices[0].issueDate");
    });

    it("checks the code formats of currency and countries", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.currency = "Euro"; }))).toContain("BR-CL-04");
        expect(errorRules(changed(domestic19, (copy) => { copy.buyer.address.countryCode = "Germany"; }))).toContain("BR-CL-14");
    });

    it("needs the country of seller and buyer", () => {
        const broken = changed(domestic19, (copy) => {
            copy.seller.address.countryCode = "";
            copy.buyer.address.countryCode = "";
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-09", "BR-11"]));
    });

    it("needs at least one line", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines = []; }))).toContain("BR-16");
    });

    it("needs a seller identifier, legal registration or VAT id", () => {
        const broken = changed(domestic19, (copy) => {
            copy.seller.vatId = undefined;
            copy.seller.legalRegistrationId = undefined;
        });
        expect(errorRules(broken)).toContain("BR-CO-26");
    });

    it("needs a scheme on electronic addresses", () => {
        const broken = changed(domestic19, (copy) => {
            copy.seller.electronicAddress = { address: "a@b.example", schemeId: "" };
            copy.buyer.electronicAddress = { address: "c@d.example", schemeId: " " };
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-62", "BR-63"]));
    });

    it("needs a country prefix on VAT ids and accepts EL for Greece", () => {
        expect(finding(changed(domestic19, (copy) => { copy.seller.vatId = "123456789"; }), "BR-CO-09")?.path).toBe("seller.vatId");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.buyer.vatId = "EL123456789"; copy.buyer.address.countryCode = "GR"; }))).toEqual([]);
    });

    it("needs a preceding invoice number in each reference", () => {
        expect(errorRules(changed(creditNote, (copy) => { copy.precedingInvoices = [{ number: "" }]; }))).toContain("BR-55");
    });
});

describe("lines", () => {
    it("needs id, quantity, unit, name and net price", () => {
        const broken = changed(domestic19, (copy) => {
            copy.lines[0].id = "";
            copy.lines[0].quantity = Number.NaN;
            copy.lines[0].unitCode = "";
            copy.lines[0].item.name = "";
            copy.lines[0].price.netPrice = Number.NaN;
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-21", "BR-22", "BR-23", "BR-25", "BR-26"]));
    });

    it("needs unique line ids", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[1].id = "1"; }))).toContain("HERP-LINE-ID");
    });

    it("checks the shape of the unit code", () => {
        expect(finding(changed(domestic19, (copy) => { copy.lines[0].unitCode = "Stück"; }), "BR-CL-23")?.path).toBe("lines[0].unitCode");
    });

    it("refuses negative net and gross prices", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            copy.lines[0].price.netPrice = -1;
            copy.lines[1].price.grossPrice = -16;
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-27", "BR-28"]));
    });

    it("needs line amounts with at most two decimals", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[1].netAmount = 322.505; }))).toContain("BR-DEC-23");
    });

    it("warns when the line net amount does not follow from quantity and price", () => {
        const broken = changed(domestic19, (copy) => { copy.lines[1].price.netPrice = 12.5; });
        expect(warningRules(broken)).toContain("HERP-LINE-NET");
        expect(finding(broken, "HERP-LINE-NET")?.path).toBe("lines[1].netAmount");
    });

    it("counts line allowances and charges into the line net amount", () => {
        expect(warningRules(mixedRatesWithFreight)).not.toContain("HERP-LINE-NET");
        expect(warningRules(changed(mixedRatesWithFreight, (copy) => { copy.lines[2].allowances = []; }))).toContain("HERP-LINE-NET");
    });

    it("needs net price = gross price - discount, as an error in XRechnung", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => { copy.lines[1].price.discount = 1; });
        expect(warningRules(broken, "en16931")).toContain("PEPPOL-EN16931-R046");
        expect(errorRules(broken, "xrechnung")).toContain("PEPPOL-EN16931-R046");
    });

    it("needs a base quantity above zero", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[0].price.baseQuantity = 0; }))).toContain("PEPPOL-EN16931-R121");
    });

    it("needs a reason on line allowances and charges", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            copy.lines[2].allowances = [{ amount: 49 }];
            copy.lines[0].charges = [{ amount: 0 }];
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-42", "BR-44"]));
    });

    it("needs a line period with an end not before its start", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[0].period = { start: "2026-12-05", end: "2026-12-01" }; }))).toContain("BR-30");
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[0].period = {}; }))).toContain("BR-CO-20");
    });

    it("needs name and value on item attributes and a scheme on standard ids", () => {
        const broken = changed(domestic19, (copy) => {
            copy.lines[0].item.attributes = [{ name: "Papier", value: "" }];
            copy.lines[0].item.standardId = { id: "4012345000016" };
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-54", "BR-64"]));
    });
});

describe("document allowances and charges", () => {
    it("needs a reason or reason code", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            copy.allowances = [{ amount: 87, vatCategory: "S", vatRate: 7 }];
            copy.charges = [{ amount: 45, vatCategory: "S", vatRate: 19, reason: " " }];
        });
        expect(errorRules(broken)).toEqual(expect.arrayContaining(["BR-33", "BR-38"]));
    });

    it("needs amounts with at most two decimals", () => {
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.charges = [{ amount: 45.001, vatCategory: "S", vatRate: 19, reason: "Fracht" }]; }))).toContain("BR-DEC-05");
    });

    it("needs a rate above zero for category S", () => {
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.charges = [{ amount: 45, vatCategory: "S", vatRate: 0, reason: "Fracht" }]; }))).toContain("BR-S-07");
    });

    it("needs amount = base x percent / 100, as an error in XRechnung", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            if (copy.allowances) {
                copy.allowances[0].percent = 4;
            }
        });
        expect(warningRules(broken, "en16931")).toContain("PEPPOL-EN16931-R040");
        expect(errorRules(broken, "xrechnung")).toContain("PEPPOL-EN16931-R040");
    });
});

describe("totals", () => {
    it("checks the sum of line nets (BR-CO-10) and points at the total", () => {
        const broken = changed(domestic19, (copy) => { copy.totals.lineTotal = 733.51; });
        expect(errorRules(broken)).toContain("BR-CO-10");
        expect(finding(broken, "BR-CO-10")?.path).toBe("totals.lineTotal");
    });

    it("checks the sums of document allowances and charges", () => {
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.allowanceTotal = 86; }))).toContain("BR-CO-11");
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.allowanceTotal = undefined; }))).toContain("BR-CO-11");
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.chargeTotal = 40; }))).toContain("BR-CO-12");
    });

    it("checks total without VAT, VAT total, total with VAT and amount due", () => {
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.taxBasisTotal = 5756; }))).toContain("BR-CO-13");
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.taxTotal = 748.11; }))).toContain("BR-CO-14");
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.grandTotal = 6462.11; }))).toContain("BR-CO-15");
        expect(errorRules(changed(mixedRatesWithFreight, (copy) => { copy.totals.duePayableAmount = 6462; }))).toContain("BR-CO-16");
    });

    it("takes prepaid and rounding amounts into the amount due", () => {
        const withPrepayment = changed(domestic19, (copy) => {
            copy.totals.prepaidAmount = 200;
            copy.totals.roundingAmount = 0.13;
            copy.totals.duePayableAmount = 673;
        });
        expect(errorRules(withPrepayment)).toEqual([]);
    });

    it("needs a due date or payment terms when an amount is due", () => {
        const broken = changed(domestic19, (copy) => {
            copy.dueDate = undefined;
            copy.paymentTermsText = undefined;
        });
        expect(errorRules(broken)).toContain("BR-CO-25");
    });

    it("needs totals with at most two decimals", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.totals.taxTotal = 139.365; }))).toContain("BR-DEC-13");
    });

    it("needs the VAT total in the accounting currency when one is given", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.taxCurrency = "CHF"; }))).toContain("BR-53");
    });

    it("needs the taxable amounts of the breakdown to add up to the total without VAT", () => {
        const broken = changed(domestic19, (copy) => {
            copy.vatBreakdown.push({ category: "S", rate: 7, taxableAmount: 0, taxAmount: 0 });
            copy.totals.taxBasisTotal = 733.5;
            copy.vatBreakdown[0].taxableAmount = 700;
            copy.vatBreakdown[0].taxAmount = 133;
        });
        expect(errorRules(broken)).toContain("HERP-TAX-BASIS");
    });
});

describe("VAT breakdown", () => {
    it("needs at least one breakdown", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.vatBreakdown = []; }))).toContain("BR-CO-18");
    });

    it("needs a rate on each breakdown except O", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.vatBreakdown[0].rate = undefined; }))).toContain("BR-48");
    });

    it("rejects a tax amount that deviates by one euro or more (BR-CO-17)", () => {
        const broken = changed(domestic19, (copy) => {
            copy.vatBreakdown[0].taxAmount = 140.37;
            copy.totals.taxTotal = 140.37;
            copy.totals.grandTotal = 873.87;
            copy.totals.duePayableAmount = 873.87;
        });
        expect(errorRules(broken)).toContain("BR-CO-17");
    });

    it("only warns about a deviation below one euro, which the official rules tolerate", () => {
        const slightlyOff = changed(domestic19, (copy) => {
            copy.vatBreakdown[0].taxAmount = 139.36;
            copy.totals.taxTotal = 139.36;
            copy.totals.grandTotal = 872.86;
            copy.totals.duePayableAmount = 872.86;
        });
        expect(errorRules(slightlyOff)).toEqual([]);
        expect(warningRules(slightlyOff)).toEqual(["BR-CO-17"]);
        expect(finding(grossPrices, "BR-CO-17")?.severity).toBe("warning");
    });

    it("rounds the expected tax exactly, half up, on decimal values", () => {
        // 733.50 x 19 % = 139.365, which binary floats would round down to 139.36
        expect(warningRules(domestic19)).toEqual([]);
    });

    it("needs the taxable amount of each S rate to match its lines, allowances and charges (BR-S-08)", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            copy.vatBreakdown[0].taxableAmount = 2900;
            copy.vatBreakdown[1].taxableAmount = 2814;
        });
        expect(errorRules(broken)).toContain("BR-S-08");
    });

    it("needs a breakdown for every rate in use", () => {
        const broken = changed(mixedRatesWithFreight, (copy) => {
            copy.vatBreakdown = [{ category: "S", rate: 19, taxableAmount: 5714, taxAmount: 1085.66 }];
            copy.totals.taxTotal = 1085.66;
            copy.totals.grandTotal = 6799.66;
            copy.totals.duePayableAmount = 6799.66;
        });
        const rules = errorRules(broken);
        expect(rules).toContain("BR-S-08");
    });

    it("needs exactly one breakdown for a category other than S", () => {
        const broken = changed(intraCommunitySupply, (copy) => {
            copy.vatBreakdown.push({ ...copy.vatBreakdown[0], taxableAmount: 0 });
        });
        expect(errorRules(broken)).toContain("BR-IC-01");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.vatBreakdown[0].category = "G"; }))).toContain("BR-IC-01");
    });

    it("needs a zero tax amount for Z, E, AE, K, G and O", () => {
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.vatBreakdown[0].taxAmount = 1; copy.totals.taxTotal = 1; copy.totals.grandTotal = 3701; copy.totals.duePayableAmount = 3701; }))).toContain("BR-IC-09");
        expect(errorRules(changed(zeroRatePhotovoltaic, (copy) => { copy.vatBreakdown[0].taxAmount = 1; copy.totals.taxTotal = 1; copy.totals.grandTotal = 6223; copy.totals.duePayableAmount = 6223; }))).toContain("BR-Z-09");
    });

    it("needs an exemption reason for E, AE, K, G and O and forbids one for S and Z", () => {
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.vatBreakdown[0].exemptionReason = undefined; copy.vatBreakdown[0].exemptionReasonCode = undefined; }))).toContain("BR-IC-10");
        expect(errorRules(changed(exportOutsideEu, (copy) => { copy.vatBreakdown[0].exemptionReason = ""; copy.vatBreakdown[0].exemptionReasonCode = undefined; }))).toContain("BR-G-10");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.vatBreakdown[0].exemptionReason = undefined; }))).toEqual([]);
        expect(errorRules(changed(domestic19, (copy) => { copy.vatBreakdown[0].exemptionReason = "steuerfrei"; }))).toContain("BR-S-10");
        expect(errorRules(changed(zeroRatePhotovoltaic, (copy) => { copy.vatBreakdown[0].exemptionReasonCode = "VATEX-EU-O"; }))).toContain("BR-Z-10");
    });

    it("needs the rate of the category on lines, allowances and charges", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.lines[0].vatRate = 0; }))).toContain("BR-S-05");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.lines[0].vatRate = 19; }))).toContain("BR-IC-05");
        expect(errorRules(changed(zeroRatePhotovoltaic, (copy) => { copy.lines[0].vatRate = undefined; }))).toContain("BR-Z-05");
    });
});

describe("rules of the VAT categories", () => {
    it("needs a seller VAT id or tax number for S (BR-S-02)", () => {
        const broken = changed(domestic19, (copy) => {
            copy.seller.vatId = undefined;
            copy.seller.taxNumber = undefined;
        });
        expect(errorRules(broken)).toContain("BR-S-02");
        expect(errorRules(changed(domestic19, (copy) => { copy.seller.vatId = undefined; }))).not.toContain("BR-S-02");
    });

    it("needs seller and buyer VAT ids, a delivery date or period and the deliver-to country for K", () => {
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.buyer.vatId = undefined; }))).toContain("BR-IC-02");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.seller.vatId = undefined; }))).toContain("BR-IC-02");
        const noDate = changed(intraCommunitySupply, (copy) => {
            if (copy.delivery) {
                copy.delivery.date = undefined;
            }
        });
        expect(errorRules(noDate)).toContain("BR-IC-11");
        expect(errorRules(changed(noDate, (copy) => { copy.invoicingPeriod = { start: "2026-12-01", end: "2026-12-02" }; }))).not.toContain("BR-IC-11");
        expect(errorRules(changed(intraCommunitySupply, (copy) => { copy.delivery = { date: "2026-12-02" }; }))).toContain("BR-IC-12");
    });

    it("needs the seller VAT id for G, a tax number is not enough", () => {
        expect(errorRules(changed(exportOutsideEu, (copy) => { copy.seller.vatId = undefined; }))).toContain("BR-G-02");
    });

    it("needs seller and buyer ids for AE (reverse charge)", () => {
        const reverseCharge = changed(domestic19, (copy) => {
            for (const line of copy.lines) {
                line.vatCategory = "AE";
                line.vatRate = 0;
            }
            copy.vatBreakdown = [{ category: "AE", rate: 0, taxableAmount: 733.5, taxAmount: 0, exemptionReason: "Steuerschuldnerschaft des Leistungsempfängers" }];
            copy.totals.taxTotal = 0;
            copy.totals.grandTotal = 733.5;
            copy.totals.duePayableAmount = 733.5;
        });
        expect(errorRules(reverseCharge)).toContain("BR-AE-02");
        expect(errorRules(changed(reverseCharge, (copy) => { copy.buyer.vatId = "DE987654321"; }))).toEqual([]);
    });

    it("needs an exemption reason for E", () => {
        const exempt = changed(domestic19, (copy) => {
            for (const line of copy.lines) {
                line.vatCategory = "E";
                line.vatRate = 0;
            }
            copy.vatBreakdown = [{ category: "E", rate: 0, taxableAmount: 733.5, taxAmount: 0 }];
            copy.totals.taxTotal = 0;
            copy.totals.grandTotal = 733.5;
            copy.totals.duePayableAmount = 733.5;
        });
        expect(errorRules(exempt)).toEqual(["BR-E-10"]);
    });

    it("does not combine O with other categories and forbids VAT ids and rates with O", () => {
        const mixed = changed(domestic19, (copy) => {
            copy.lines[2].vatCategory = "O";
            copy.lines[2].vatRate = undefined;
            copy.vatBreakdown = [
                { category: "S", rate: 19, taxableAmount: 563.5, taxAmount: 107.07 },
                { category: "O", taxableAmount: 170, taxAmount: 0, exemptionReason: "Nicht steuerbar" },
            ];
            copy.totals.taxTotal = 107.07;
            copy.totals.grandTotal = 840.57;
            copy.totals.duePayableAmount = 840.57;
        });
        expect(errorRules(mixed)).toEqual(expect.arrayContaining(["BR-O-11", "BR-O-02"]));

        const onlyO = changed(domestic19, (copy) => {
            copy.seller.vatId = undefined;
            for (const line of copy.lines) {
                line.vatCategory = "O";
                line.vatRate = undefined;
            }
            copy.vatBreakdown = [{ category: "O", taxableAmount: 733.5, taxAmount: 0, exemptionReason: "Nicht steuerbar" }];
            copy.totals.taxTotal = 0;
            copy.totals.grandTotal = 733.5;
            copy.totals.duePayableAmount = 733.5;
        });
        expect(errorRules(onlyO)).toEqual([]);
        expect(errorRules(changed(onlyO, (copy) => { copy.lines[0].vatRate = 0; }))).toContain("BR-O-05");
        expect(errorRules(onlyO, "xrechnung")).toContain("BR-DE-14");
    });
});

describe("payment instructions", () => {
    it("needs a payment means code", () => {
        expect(errorRules(changed(domestic19, (copy) => { if (copy.paymentInstructions) { copy.paymentInstructions.meansCode = ""; } }))).toContain("BR-49");
        expect(errorRules(changed(domestic19, (copy) => { if (copy.paymentInstructions) { copy.paymentInstructions.meansCode = "SEPA"; } }))).toContain("BR-CL-16");
    });

    it("needs an account for a credit transfer", () => {
        expect(errorRules(changed(domestic19, (copy) => { if (copy.paymentInstructions) { copy.paymentInstructions.creditTransfers = []; } }))).toContain("BR-61");
        expect(errorRules(changed(domestic19, (copy) => { if (copy.paymentInstructions) { copy.paymentInstructions.creditTransfers = [{ iban: " " }]; } }))).toContain("BR-50");
    });

    it("refuses a full card number", () => {
        const broken = changed(domestic19, (copy) => { copy.paymentInstructions = { meansCode: "54", paymentCard: { accountNumber: "4111111111111111" } }; });
        expect(errorRules(broken)).toContain("BR-51");
    });
});

describe("invoicing period", () => {
    it("needs an end not before the start and at least one date", () => {
        expect(errorRules(changed(domestic19, (copy) => { copy.invoicingPeriod = { start: "2026-12-05", end: "2026-12-01" }; }))).toContain("BR-29");
        expect(errorRules(changed(domestic19, (copy) => { copy.invoicingPeriod = {}; }))).toContain("BR-CO-19");
    });

    it("warns when neither a delivery date nor a period is given", () => {
        const broken = changed(domestic19, (copy) => { copy.delivery = undefined; });
        expect(warningRules(broken)).toContain("HERP-DELIVERY-DATE");
        expect(warningRules(changed(broken, (copy) => { for (const line of copy.lines) { line.period = { start: "2026-12-01" }; } }))).not.toContain("HERP-DELIVERY-DATE");
    });
});

describe("XRechnung rules", () => {
    it("needs payment instructions, seller contact, buyer reference and the electronic addresses", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => {
            copy.paymentInstructions = undefined;
            copy.seller.contact = undefined;
            copy.buyerReference = undefined;
            copy.seller.electronicAddress = undefined;
            copy.buyer.electronicAddress = undefined;
        });
        expect(errorRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-1", "BR-DE-2", "BR-DE-15", "PEPPOL-EN16931-R020", "PEPPOL-EN16931-R010"]));
    });

    it("needs contact name, phone and e-mail of the seller", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => { copy.seller.contact = { name: "", phone: "", email: "" }; });
        expect(errorRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-5", "BR-DE-6", "BR-DE-7"]));
    });

    it("needs city and post code of seller, buyer and deliver-to address", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => {
            copy.seller.address.city = undefined;
            copy.seller.address.postCode = undefined;
            copy.buyer.address.city = "";
            copy.buyer.address.postCode = "";
            copy.delivery = { address: { countryCode: "DE" } };
        });
        expect(errorRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-3", "BR-DE-4", "BR-DE-8", "BR-DE-9", "BR-DE-10", "BR-DE-11"]));
    });

    it("needs a seller VAT id or tax number (BR-DE-16)", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => {
            copy.seller.vatId = undefined;
            copy.seller.taxNumber = undefined;
        });
        expect(errorRules(broken, "xrechnung")).toContain("BR-DE-16");
    });

    it("warns about type codes XRechnung does not list and about a corrected invoice without its predecessor", () => {
        expect(warningRules(changed(xrechnungPublicBuyer, (copy) => { copy.typeCode = "386"; }), "xrechnung")).toContain("BR-DE-17");
        expect(warningRules(changed(xrechnungPublicBuyer, (copy) => { copy.typeCode = "384"; }), "xrechnung")).toContain("BR-DE-26");
    });

    it("checks the Skonto syntax of BT-20", () => {
        const noLineBreak = changed(xrechnungPublicBuyer, (copy) => { copy.paymentTermsText = "#SKONTO#TAGE=10#PROZENT=2.00#"; });
        expect(errorRules(noLineBreak, "xrechnung")).toContain("BR-DE-18");
        const badPercent = changed(xrechnungPublicBuyer, (copy) => { copy.paymentTermsText = "#SKONTO#TAGE=10#PROZENT=2#\n"; });
        expect(errorRules(badPercent, "xrechnung")).toContain("BR-DE-18");
        expect(warningRules(badPercent, "en16931")).toContain("BR-DE-18");
        const freeTextOnly = changed(xrechnungPublicBuyer, (copy) => { copy.paymentTermsText = "Zahlbar sofort."; });
        expect(errorRules(freeTextOnly, "xrechnung")).toEqual([]);
        const freeTextFirst = changed(xrechnungPublicBuyer, (copy) => { copy.paymentTermsText = "Zahlbar in 30 Tagen.\n#SKONTO#TAGE=10#PROZENT=2.00#\n"; });
        expect(errorRules(freeTextFirst, "xrechnung")).toEqual([]);
        expect(errorRules(skontoInvoice, "xrechnung")).toEqual([]);
    });

    it("checks the IBAN with the means code 58 and 59 as a warning", () => {
        const badIban = changed(xrechnungPublicBuyer, (copy) => { if (copy.paymentInstructions?.creditTransfers) { copy.paymentInstructions.creditTransfers[0].iban = "DE89370400440532013001"; } });
        expect(warningRules(badIban, "xrechnung")).toContain("BR-DE-19");
        const debit = changed(zeroRatePhotovoltaic, (copy) => {
            copy.buyerReference = "Kunde 77";
            if (copy.paymentInstructions?.directDebit) {
                copy.paymentInstructions.directDebit.debitedIban = "DE02120300000000202052";
            }
        });
        expect(warningRules(debit, "xrechnung")).toContain("BR-DE-20");
    });

    it("needs the group that belongs to the means code and no other", () => {
        const transferWithoutAccount = changed(xrechnungPublicBuyer, (copy) => { if (copy.paymentInstructions) { copy.paymentInstructions.creditTransfers = undefined; } });
        expect(errorRules(transferWithoutAccount, "xrechnung")).toContain("BR-DE-23-a");
        const transferWithDebit = changed(xrechnungPublicBuyer, (copy) => {
            if (copy.paymentInstructions) {
                copy.paymentInstructions.directDebit = { mandateReference: "M1", creditorId: "DE98ZZZ09999999999", debitedIban: "DE02120300000000202051" };
            }
        });
        expect(errorRules(transferWithDebit, "xrechnung")).toContain("BR-DE-23-b");
        const cardWithout = changed(xrechnungPublicBuyer, (copy) => { copy.paymentInstructions = { meansCode: "54", creditTransfers: [{ iban: "DE89370400440532013000" }] }; });
        expect(errorRules(cardWithout, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-24-a", "BR-DE-24-b"]));
        const debitWithout = changed(xrechnungPublicBuyer, (copy) => { copy.paymentInstructions = { meansCode: "59", creditTransfers: [{ iban: "DE89370400440532013000" }] }; });
        expect(errorRules(debitWithout, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-25-a", "BR-DE-25-b"]));
    });

    it("needs mandate, creditor id and debited account for a direct debit", () => {
        const broken = changed(zeroRatePhotovoltaic, (copy) => {
            copy.buyerReference = "Kunde 77";
            if (copy.paymentInstructions?.directDebit) {
                copy.paymentInstructions.directDebit = { mandateReference: "", creditorId: "", debitedIban: "" };
            }
        });
        expect(errorRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["PEPPOL-EN16931-R061", "BR-DE-30", "BR-DE-31"]));
    });

    it("warns about a phone number with less than three digits and a malformed e-mail", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => { copy.seller.contact = { name: "Buchhaltung", phone: "+49", email: "buchhaltung.example" }; });
        expect(warningRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["BR-DE-27", "BR-DE-28"]));
    });

    it("needs line periods inside the invoicing period", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => { copy.lines[1].period = { start: "2026-11-30", end: "2026-12-05" }; });
        expect(errorRules(broken, "xrechnung")).toEqual(expect.arrayContaining(["PEPPOL-EN16931-R110", "PEPPOL-EN16931-R111"]));
        expect(errorRules(broken, "en16931")).toEqual([]);
    });

    it("needs a VAT accounting currency that differs from the invoice currency", () => {
        const broken = changed(xrechnungPublicBuyer, (copy) => {
            copy.taxCurrency = "EUR";
            copy.totals.taxTotalInTaxCurrency = 101.65;
        });
        expect(errorRules(broken, "xrechnung")).toContain("PEPPOL-EN16931-R005");
    });
});
