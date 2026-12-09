import type { IEInvoice } from "../model.js";
import { bakeryBuyer, printShopSeller, printShopTransfer } from "./parties.js";

/**
 * @file Fixtures of domestic German invoices: a plain 19 % invoice with several lines, one with a 7 % line,
 * a line allowance, a document level allowance and a freight charge, and a credit note that refers to
 * the first invoice.
 */

/** Domestic invoice, all lines 19 %, one price per 1000 pieces (base quantity). */
export const domestic19: IEInvoice = {
    number: "RE-2026-1001",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2026-12-21",
    orderReference: "PO-4711",
    despatchAdviceReference: "LS-2026-0815",
    paymentTermsText: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
    notes: [{ text: "Vielen Dank für Ihren Auftrag." }],
    seller: printShopSeller,
    buyer: bakeryBuyer,
    delivery: { date: "2026-12-03" },
    paymentInstructions: printShopTransfer("RE-2026-1001"),
    totals: {
        lineTotal: 733.5,
        taxBasisTotal: 733.5,
        taxTotal: 139.37,
        grandTotal: 872.87,
        duePayableAmount: 872.87,
    },
    vatBreakdown: [{ category: "S", rate: 19, taxableAmount: 733.5, taxAmount: 139.37 }],
    lines: [
        {
            id: "1",
            quantity: 5000,
            unitCode: "H87",
            netAmount: 241,
            price: { netPrice: 48.2, baseQuantity: 1000 },
            vatCategory: "S",
            vatRate: 19,
            item: {
                name: "Flyer DIN A5",
                description: "4/4-farbig, 135 g/m² Bilderdruck matt",
                sellerId: "FLY-A5-135",
                attributes: [{ name: "Papier", value: "135 g/m² matt" }],
            },
        },
        {
            id: "2",
            quantity: 25,
            unitCode: "H87",
            netAmount: 322.5,
            price: { netPrice: 12.9 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Plakat DIN A1", sellerId: "PLA-A1" },
        },
        {
            id: "3",
            quantity: 2.5,
            unitCode: "HUR",
            netAmount: 170,
            price: { netPrice: 68 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Gestaltung und Satz" },
        },
    ],
};

/** Domestic invoice with 19 % and 7 % lines, a price discount, a line allowance, a document allowance and freight. */
export const mixedRatesWithFreight: IEInvoice = {
    number: "RE-2026-1002",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2027-01-06",
    orderReference: "Bestellung vom 20.11.2026",
    projectReference: "Jubiläum 2027",
    paymentTermsText: "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
    seller: printShopSeller,
    buyer: bakeryBuyer,
    delivery: {
        date: "2026-12-04",
        partyName: "Bäckerei Sonnenkorn KG, Filiale Oberhausen",
        address: { line1: "Donauwörther Straße 50", postCode: "86154", city: "Augsburg", countryCode: "DE" },
    },
    paymentInstructions: printShopTransfer("RE-2026-1002"),
    allowances: [
        { amount: 87, baseAmount: 2900, percent: 3, vatCategory: "S", vatRate: 7, reason: "Rabatt für Vereinsmitglieder", reasonCode: "95" },
    ],
    charges: [{ amount: 45, vatCategory: "S", vatRate: 19, reason: "Versandkosten", reasonCode: "FC" }],
    totals: {
        lineTotal: 5756,
        allowanceTotal: 87,
        chargeTotal: 45,
        taxBasisTotal: 5714,
        taxTotal: 748.1,
        grandTotal: 6462.1,
        duePayableAmount: 6462.1,
    },
    vatBreakdown: [
        { category: "S", rate: 19, taxableAmount: 2901, taxAmount: 551.19 },
        { category: "S", rate: 7, taxableAmount: 2813, taxAmount: 196.91 },
    ],
    lines: [
        {
            id: "1",
            quantity: 500,
            unitCode: "H87",
            netAmount: 1925,
            price: { netPrice: 3.85 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Broschüre DIN A4, 32 Seiten", sellerId: "BRO-A4-32" },
        },
        {
            id: "2",
            quantity: 200,
            unitCode: "H87",
            netAmount: 2900,
            price: { netPrice: 14.5, grossPrice: 16, discount: 1.5 },
            vatCategory: "S",
            vatRate: 7,
            item: {
                name: "Buch „Chronik des Musikvereins“",
                sellerId: "BUCH-CHRONIK",
                standardId: { id: "4012345000016", schemeId: "0160" },
                originCountry: "DE",
            },
        },
        {
            id: "3",
            quantity: 100,
            unitCode: "H87",
            netAmount: 931,
            price: { netPrice: 9.8 },
            allowances: [{ amount: 49, baseAmount: 980, percent: 5, reason: "Mengenrabatt", reasonCode: "95" }],
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Wandkalender 2027", sellerId: "KAL-2027" },
        },
    ],
};

/** Credit note for part of the first invoice. */
export const creditNote: IEInvoice = {
    number: "GS-2026-0007",
    issueDate: "2026-12-10",
    typeCode: "381",
    currency: "EUR",
    paymentTermsText: "Der Betrag wird innerhalb von 7 Tagen auf Ihr Konto überwiesen.",
    notes: [{ text: "Gutschrift zur Rechnung RE-2026-1001 vom 07.12.2026 wegen Farbabweichung." }],
    precedingInvoices: [{ number: "RE-2026-1001", issueDate: "2026-12-07" }],
    seller: printShopSeller,
    buyer: bakeryBuyer,
    delivery: { date: "2026-12-03" },
    totals: {
        lineTotal: 82.2,
        taxBasisTotal: 82.2,
        taxTotal: 15.62,
        grandTotal: 97.82,
        duePayableAmount: 97.82,
    },
    vatBreakdown: [{ category: "S", rate: 19, taxableAmount: 82.2, taxAmount: 15.62 }],
    lines: [
        {
            id: "1",
            quantity: 1000,
            unitCode: "H87",
            netAmount: 48.2,
            price: { netPrice: 48.2, baseQuantity: 1000 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Flyer DIN A5 (Reklamation)", sellerId: "FLY-A5-135" },
        },
        {
            id: "2",
            quantity: 0.5,
            unitCode: "HUR",
            netAmount: 34,
            price: { netPrice: 68 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Gestaltung und Satz (Kulanz)" },
        },
    ],
};
