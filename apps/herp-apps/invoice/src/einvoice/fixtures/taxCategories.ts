import type { IEInvoice } from "../model.js";
import { frenchBuyer, printShopSeller, printShopTransfer, privateBuyer, solarSeller, swissBuyer } from "./parties.js";

/**
 * @file Fixtures for the VAT categories other than S: an intra-community supply (K) to France, an export
 * (G) to Switzerland and a domestic zero rate (Z) for a photovoltaic system after § 12 (3) UStG.
 */

/** Intra-community supply of goods to a French business. */
export const intraCommunitySupply: IEInvoice = {
    number: "RE-2026-1003",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2027-01-06",
    orderReference: "BC-2026-118",
    paymentTermsText: "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
    seller: printShopSeller,
    buyer: frenchBuyer,
    delivery: {
        date: "2026-12-02",
        address: { line1: "14 Rue des Tisserands", postCode: "69002", city: "Lyon", countryCode: "FR" },
    },
    paymentInstructions: printShopTransfer("RE-2026-1003"),
    totals: {
        lineTotal: 3700,
        taxBasisTotal: 3700,
        taxTotal: 0,
        grandTotal: 3700,
        duePayableAmount: 3700,
    },
    vatBreakdown: [
        {
            category: "K",
            rate: 0,
            taxableAmount: 3700,
            taxAmount: 0,
            exemptionReason: "Steuerfreie innergemeinschaftliche Lieferung (§ 4 Nr. 1 Buchst. b, § 6a UStG)",
            exemptionReasonCode: "VATEX-EU-IC",
        },
    ],
    lines: [
        {
            id: "1",
            quantity: 2.5,
            unitCode: "TNE",
            netAmount: 2950,
            price: { netPrice: 1180 },
            vatCategory: "K",
            vatRate: 0,
            item: { name: "Offsetpapier 90 g/m², 70 x 100 cm", sellerId: "PAP-OFF-90" },
        },
        {
            id: "2",
            quantity: 40,
            unitCode: "H87",
            netAmount: 750,
            price: { netPrice: 18.75 },
            vatCategory: "K",
            vatRate: 0,
            item: { name: "Druckplatte CTP 745 x 605 mm", sellerId: "CTP-745" },
        },
    ],
};

/** Export of goods to a Swiss business. */
export const exportOutsideEu: IEInvoice = {
    number: "RE-2026-1005",
    issueDate: "2026-12-07",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2027-01-06",
    orderReference: "BV-77/2026",
    paymentTermsText: "Zahlbar innerhalb von 30 Tagen ohne Abzug.",
    seller: printShopSeller,
    buyer: swissBuyer,
    delivery: {
        date: "2026-12-01",
        address: { line1: "Seestrasse 41", postCode: "8002", city: "Zürich", countryCode: "CH" },
    },
    paymentInstructions: printShopTransfer("RE-2026-1005"),
    totals: {
        lineTotal: 6490,
        taxBasisTotal: 6490,
        taxTotal: 0,
        grandTotal: 6490,
        duePayableAmount: 6490,
    },
    vatBreakdown: [
        {
            category: "G",
            rate: 0,
            taxableAmount: 6490,
            taxAmount: 0,
            exemptionReason: "Steuerfreie Ausfuhrlieferung (§ 4 Nr. 1 Buchst. a, § 6 UStG)",
            exemptionReasonCode: "VATEX-EU-G",
        },
    ],
    lines: [
        {
            id: "1",
            quantity: 300,
            unitCode: "H87",
            netAmount: 6420,
            price: { netPrice: 21.4 },
            vatCategory: "G",
            vatRate: 0,
            item: { name: "Bildband „Alpenlicht“, Hardcover", sellerId: "BB-ALPEN" },
        },
        {
            id: "2",
            quantity: 2,
            unitCode: "XPX",
            netAmount: 70,
            price: { netPrice: 35 },
            vatCategory: "G",
            vatRate: 0,
            item: { name: "Verpackung und Palettierung" },
        },
    ],
};

/** Photovoltaic system for a private home at the zero rate of § 12 (3) UStG, paid by SEPA direct debit. */
export const zeroRatePhotovoltaic: IEInvoice = {
    number: "RE-S-2026-0315",
    issueDate: "2026-12-01",
    typeCode: "380",
    currency: "EUR",
    dueDate: "2026-12-15",
    paymentTermsText: "Der Rechnungsbetrag wird am 15.12.2026 per SEPA-Lastschrift eingezogen.",
    notes: [
        {
            text: "Nullsteuersatz nach § 12 Abs. 3 UStG: Lieferung und Installation einer Photovoltaikanlage auf einem Wohngebäude.",
            subjectCode: "TXD",
        },
    ],
    seller: solarSeller,
    buyer: privateBuyer,
    delivery: {
        date: "2026-11-28",
        address: { line1: "Birkenweg 12", postCode: "87719", city: "Mindelheim", countryCode: "DE" },
    },
    paymentInstructions: {
        meansCode: "59",
        remittanceInformation: "RE-S-2026-0315",
        directDebit: {
            mandateReference: "MANDAT-2026-0042",
            creditorId: "DE98ZZZ09999999999",
            debitedIban: "DE02120300000000202051",
        },
    },
    totals: {
        lineTotal: 6222,
        taxBasisTotal: 6222,
        taxTotal: 0,
        grandTotal: 6222,
        duePayableAmount: 6222,
    },
    vatBreakdown: [{ category: "Z", rate: 0, taxableAmount: 6222, taxAmount: 0 }],
    lines: [
        {
            id: "1",
            quantity: 20,
            unitCode: "H87",
            netAmount: 3780,
            price: { netPrice: 189 },
            vatCategory: "Z",
            vatRate: 0,
            item: { name: "PV-Modul 430 Wp", sellerId: "PV-430" },
        },
        {
            id: "2",
            quantity: 1,
            unitCode: "H87",
            netAmount: 1450,
            price: { netPrice: 1450 },
            vatCategory: "Z",
            vatRate: 0,
            item: { name: "Hybrid-Wechselrichter 8 kW", sellerId: "WR-8K" },
        },
        {
            id: "3",
            quantity: 16,
            unitCode: "HUR",
            netAmount: 992,
            price: { netPrice: 62 },
            vatCategory: "Z",
            vatRate: 0,
            item: { name: "Montage und Inbetriebnahme" },
        },
    ],
};
