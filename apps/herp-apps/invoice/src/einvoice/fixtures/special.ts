import { skontoText } from "../cii.js";
import { distributeNet, netPriceFromLine, taxFromGross } from "../gross.js";
import type { IEInvoice } from "../model.js";
import { joineryBuyer, LEITWEG_ID, printShopSeller, printShopTransfer, publicBuyer } from "./parties.js";

/**
 * @file Fixtures for the special cases: an invoice whose prices include VAT (line nets derived with the
 * gross helpers, the 19 % group shows the one cent BR-CO-17 deviation the official rules tolerate), an
 * XRechnung for a public buyer with a Leitweg-ID, and a Skonto invoice with two discount tiers. The net unit
 * prices of the gross invoice come from the distributed line nets, so quantity x price gives them again.
 */

const round2 = (value: number): number => Math.round(value * 100) / 100;

// Prices including VAT, as the customer saw them. The 19 % group holds two lines and the postage.
const grossLines19 = [59.9, 74.85];
const grossPostage19 = 4.95;
const gross19 = round2(grossLines19[0] + grossLines19[1] + grossPostage19);
const tax19 = taxFromGross(gross19, 19);
const [net1, net2, netPostage] = distributeNet([...grossLines19, grossPostage19], 19, round2(gross19 - tax19));
const gross7 = 79.6;
const tax7 = taxFromGross(gross7, 7);
const [net3] = distributeNet([gross7], 7, round2(gross7 - tax7));
const lineTotal = round2(net1 + net2 + net3);
const taxBasisTotal = round2(lineTotal + netPostage);
const taxTotal = round2(tax19 + tax7);

/** Invoice from prices including VAT: EN 16931 only knows net amounts, so they are derived per rate group. */
export const grossPrices: IEInvoice = {
    number: "RE-2026-1004",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2026-12-21",
    paymentTermsText: "Zahlbar innerhalb von 14 Tagen ohne Abzug.",
    notes: [{ text: "Die Preise des Angebots enthalten die Umsatzsteuer. Die Nettobeträge sind je Steuersatz daraus abgeleitet." }],
    seller: printShopSeller,
    buyer: joineryBuyer,
    delivery: { date: "2026-12-05" },
    paymentInstructions: printShopTransfer("RE-2026-1004"),
    charges: [{ amount: netPostage, vatCategory: "S", vatRate: 19, reason: "Porto", reasonCode: "FC" }],
    totals: {
        lineTotal,
        chargeTotal: netPostage,
        taxBasisTotal,
        taxTotal,
        grandTotal: round2(gross19 + gross7),
        duePayableAmount: round2(gross19 + gross7),
    },
    vatBreakdown: [
        { category: "S", rate: 19, taxableAmount: round2(gross19 - tax19), taxAmount: tax19 },
        { category: "S", rate: 7, taxableAmount: round2(gross7 - tax7), taxAmount: tax7 },
    ],
    lines: [
        {
            id: "1",
            quantity: 1,
            unitCode: "H87",
            netAmount: net1,
            price: { netPrice: netPriceFromLine(net1, 1) },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Visitenkarten, 250 Stück", sellerId: "VK-250" },
        },
        {
            id: "2",
            quantity: 3,
            unitCode: "H87",
            netAmount: net2,
            price: { netPrice: netPriceFromLine(net2, 3) },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Holzstempel mit Firmenlogo", sellerId: "ST-HOLZ" },
        },
        {
            id: "3",
            quantity: 2,
            unitCode: "H87",
            netAmount: net3,
            price: { netPrice: netPriceFromLine(net3, 2) },
            vatCategory: "S",
            vatRate: 7,
            item: { name: "Fachbuch „Werkstattpraxis Holz“", sellerId: "BUCH-HOLZ" },
        },
    ],
};

/** XRechnung for a public buyer: the Leitweg-ID is the buyer reference and the buyer's electronic address. */
export const xrechnungPublicBuyer: IEInvoice = {
    number: "RE-2026-1006",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2027-01-06",
    buyerReference: LEITWEG_ID,
    orderReference: "BEST-2026-334",
    contractReference: "RV-2025-17",
    paymentTermsText: skontoText([{ days: 10, percent: 2 }]) + "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
    seller: printShopSeller,
    buyer: publicBuyer,
    invoicingPeriod: { start: "2026-12-01", end: "2026-12-04" },
    paymentInstructions: printShopTransfer("RE-2026-1006"),
    totals: {
        lineTotal: 535,
        taxBasisTotal: 535,
        taxTotal: 101.65,
        grandTotal: 636.65,
        duePayableAmount: 636.65,
    },
    vatBreakdown: [{ category: "S", rate: 19, taxableAmount: 535, taxAmount: 101.65 }],
    lines: [
        {
            id: "1",
            quantity: 10000,
            unitCode: "H87",
            netAmount: 395,
            orderLineReference: "1",
            price: { netPrice: 39.5, baseQuantity: 1000 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Briefbogen DIN A4, 1/0-farbig", sellerId: "BB-A4" },
        },
        {
            id: "2",
            quantity: 5000,
            unitCode: "H87",
            netAmount: 140,
            orderLineReference: "2",
            buyerAccountingReference: "4711-0815",
            period: { start: "2026-12-02", end: "2026-12-03" },
            price: { netPrice: 28, baseQuantity: 1000 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Briefumschläge DIN lang mit Fenster", sellerId: "UM-DL-F" },
        },
    ],
};

/** Domestic invoice with two Skonto tiers in BT-20, valid for both profiles. */
export const skontoInvoice: IEInvoice = {
    number: "RE-2026-1007",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2027-01-06",
    buyerReference: "Werkhalle Nord",
    paymentTermsText:
        skontoText([{ days: 7, percent: 3 }, { days: 14, percent: 2, baseAmount: 600 }]) +
        "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
    seller: printShopSeller,
    buyer: joineryBuyer,
    delivery: { date: "2026-12-05" },
    paymentInstructions: printShopTransfer("RE-2026-1007"),
    totals: {
        lineTotal: 656,
        taxBasisTotal: 656,
        taxTotal: 124.64,
        grandTotal: 780.64,
        duePayableAmount: 780.64,
    },
    vatBreakdown: [{ category: "S", rate: 19, taxableAmount: 656, taxAmount: 124.64 }],
    lines: [
        {
            id: "1",
            quantity: 4,
            unitCode: "H87",
            netAmount: 356,
            price: { netPrice: 89 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Baustellenbanner 3 x 1 m", sellerId: "BAN-3X1" },
        },
        {
            id: "2",
            quantity: 12.5,
            unitCode: "MTK",
            netAmount: 300,
            price: { netPrice: 24 },
            vatCategory: "S",
            vatRate: 19,
            item: { name: "Folienbeschriftung Fahrzeug", description: "Zuschnitt und Montage" },
        },
    ],
};
