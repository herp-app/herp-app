import { describe, expect, it } from "@jest/globals";
import { buildCii, BUSINESS_PROCESS_PEPPOL_BILLING, GUIDELINE_EN16931, GUIDELINE_XRECHNUNG, skontoText } from "./cii.js";
import {
    creditNote,
    domestic19,
    EINVOICE_FIXTURES,
    intraCommunitySupply,
    mixedRatesWithFreight,
    skontoInvoice,
    xrechnungPublicBuyer,
    zeroRatePhotovoltaic,
} from "./fixtures/index.js";
import type { IEInvoice } from "./model.js";
import { childNames, findAll, readXml, textAt, textsAt, type IReadElement } from "./testing/readXml.js";

/**
 * @file Specs for the UN/CEFACT CII D16B builder: the element order the schema needs, the profile ids,
 * the number formats, escaping and the Skonto syntax of BT-20.
 */

const TX = "rsm:SupplyChainTradeTransaction";
const AGREEMENT = `${TX}/ram:ApplicableHeaderTradeAgreement`;
const DELIVERY = `${TX}/ram:ApplicableHeaderTradeDelivery`;
const SETTLEMENT = `${TX}/ram:ApplicableHeaderTradeSettlement`;
const SUMMATION = `${SETTLEMENT}/ram:SpecifiedTradeSettlementHeaderMonetarySummation`;
const LINE = `${TX}/ram:IncludedSupplyChainTradeLineItem`;

function build(invoice: IEInvoice, profile: "en16931" | "xrechnung" = "en16931"): IReadElement {
    return readXml(buildCii(invoice, { profile }));
}

function only(root: IReadElement, path: string): IReadElement {
    const found = findAll(root, path);
    expect(found.length).toBe(1);
    return found[0];
}

describe("buildCii document frame", () => {
    it("writes a UTF-8 XML declaration and the CII root with its namespaces", () => {
        const xml = buildCii(domestic19, { profile: "en16931" });
        expect(xml.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<rsm:CrossIndustryInvoice ")).toBe(true);
        const root = readXml(xml);
        expect(root.name).toBe("rsm:CrossIndustryInvoice");
        expect(root.attributes["xmlns:rsm"]).toBe("urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100");
        expect(root.attributes["xmlns:ram"]).toBe("urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100");
        expect(root.attributes["xmlns:udt"]).toBe("urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100");
        expect(root.attributes["xmlns:qdt"]).toBe("urn:un:unece:uncefact:data:standard:QualifiedDataType:100");
        expect(childNames(root)).toEqual(["rsm:ExchangedDocumentContext", "rsm:ExchangedDocument", "rsm:SupplyChainTradeTransaction"]);
    });

    it("writes the EN 16931 guideline id without a business process", () => {
        const root = build(domestic19);
        expect(textAt(root, "rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID")).toBe(GUIDELINE_EN16931);
        expect(GUIDELINE_EN16931).toBe("urn:cen.eu:en16931:2017");
        expect(findAll(root, "rsm:ExchangedDocumentContext/ram:BusinessProcessSpecifiedDocumentContextParameter")).toEqual([]);
    });

    it("writes the XRechnung 3.0 guideline id and the Peppol billing process", () => {
        const root = build(xrechnungPublicBuyer, "xrechnung");
        expect(GUIDELINE_XRECHNUNG).toBe("urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0");
        expect(BUSINESS_PROCESS_PEPPOL_BILLING).toBe("urn:fdc:peppol.eu:2017:poacc:billing:01:1.0");
        expect(childNames(only(root, "rsm:ExchangedDocumentContext"))).toEqual([
            "ram:BusinessProcessSpecifiedDocumentContextParameter",
            "ram:GuidelineSpecifiedDocumentContextParameter",
        ]);
        expect(textAt(root, "rsm:ExchangedDocumentContext/ram:BusinessProcessSpecifiedDocumentContextParameter/ram:ID")).toBe(BUSINESS_PROCESS_PEPPOL_BILLING);
        expect(textAt(root, "rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID")).toBe(GUIDELINE_XRECHNUNG);
    });

    it("writes number, type code, issue date in format 102 and the notes", () => {
        const root = build(domestic19);
        const document = only(root, "rsm:ExchangedDocument");
        expect(childNames(document)).toEqual(["ram:ID", "ram:TypeCode", "ram:IssueDateTime", "ram:IncludedNote"]);
        expect(textAt(document, "ram:ID")).toBe("RE-2026-1001");
        expect(textAt(document, "ram:TypeCode")).toBe("380");
        const date = only(document, "ram:IssueDateTime/udt:DateTimeString");
        expect(date.attributes.format).toBe("102");
        expect(date.text).toBe("20261207");
        expect(textAt(document, "ram:IncludedNote/ram:Content")).toBe("Vielen Dank für Ihren Auftrag.");
    });

    it("writes a note's subject code after its content", () => {
        const root = build(zeroRatePhotovoltaic);
        expect(childNames(only(root, "rsm:ExchangedDocument/ram:IncludedNote"))).toEqual(["ram:Content", "ram:SubjectCode"]);
        expect(textAt(root, "rsm:ExchangedDocument/ram:IncludedNote/ram:SubjectCode")).toBe("TXD");
    });

    it("puts the lines before agreement, delivery and settlement", () => {
        const root = build(domestic19);
        expect(childNames(only(root, TX))).toEqual([
            "ram:IncludedSupplyChainTradeLineItem",
            "ram:IncludedSupplyChainTradeLineItem",
            "ram:IncludedSupplyChainTradeLineItem",
            "ram:ApplicableHeaderTradeAgreement",
            "ram:ApplicableHeaderTradeDelivery",
            "ram:ApplicableHeaderTradeSettlement",
        ]);
    });

    it("keeps an empty header delivery because the schema needs it", () => {
        const withoutDelivery: IEInvoice = { ...domestic19, delivery: undefined, despatchAdviceReference: undefined };
        const xml = buildCii(withoutDelivery, { profile: "en16931" });
        expect(xml).toContain("<ram:ApplicableHeaderTradeDelivery/>");
    });

    it("is deterministic", () => {
        expect(buildCii(mixedRatesWithFreight, { profile: "en16931" })).toBe(buildCii(mixedRatesWithFreight, { profile: "en16931" }));
    });
});

describe("buildCii lines", () => {
    it("writes line id, product, price with base quantity, quantity with unit, tax and line total in schema order", () => {
        const root = build(domestic19);
        const line = findAll(root, LINE)[0];
        expect(childNames(line)).toEqual([
            "ram:AssociatedDocumentLineDocument",
            "ram:SpecifiedTradeProduct",
            "ram:SpecifiedLineTradeAgreement",
            "ram:SpecifiedLineTradeDelivery",
            "ram:SpecifiedLineTradeSettlement",
        ]);
        expect(textAt(line, "ram:AssociatedDocumentLineDocument/ram:LineID")).toBe("1");
        expect(childNames(only(line, "ram:SpecifiedTradeProduct"))).toEqual([
            "ram:SellerAssignedID",
            "ram:Name",
            "ram:Description",
            "ram:ApplicableProductCharacteristic",
        ]);
        expect(textAt(line, "ram:SpecifiedTradeProduct/ram:Name")).toBe("Flyer DIN A5");
        expect(textAt(line, "ram:SpecifiedTradeProduct/ram:ApplicableProductCharacteristic/ram:Description")).toBe("Papier");
        expect(textAt(line, "ram:SpecifiedTradeProduct/ram:ApplicableProductCharacteristic/ram:Value")).toBe("135 g/m² matt");
        expect(textAt(line, "ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount")).toBe("48.20");
        const basis = only(line, "ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:BasisQuantity");
        expect(basis.attributes.unitCode).toBe("H87");
        expect(basis.text).toBe("1000");
        const quantity = only(line, "ram:SpecifiedLineTradeDelivery/ram:BilledQuantity");
        expect(quantity.attributes.unitCode).toBe("H87");
        expect(quantity.text).toBe("5000");
        const tax = only(line, "ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax");
        expect(childNames(tax)).toEqual(["ram:TypeCode", "ram:CategoryCode", "ram:RateApplicablePercent"]);
        expect(textAt(tax, "ram:TypeCode")).toBe("VAT");
        expect(textAt(tax, "ram:CategoryCode")).toBe("S");
        expect(textAt(tax, "ram:RateApplicablePercent")).toBe("19.00");
        expect(textAt(line, "ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount")).toBe("241.00");
    });

    it("writes quantities with up to four decimals", () => {
        const root = build(domestic19);
        expect(textAt(findAll(root, LINE)[2], "ram:SpecifiedLineTradeDelivery/ram:BilledQuantity")).toBe("2.5");
    });

    it("writes the gross price with its price discount and the net price", () => {
        const root = build(mixedRatesWithFreight);
        const agreement = only(findAll(root, LINE)[1], "ram:SpecifiedLineTradeAgreement");
        expect(childNames(agreement)).toEqual(["ram:GrossPriceProductTradePrice", "ram:NetPriceProductTradePrice"]);
        const gross = only(agreement, "ram:GrossPriceProductTradePrice");
        expect(childNames(gross)).toEqual(["ram:ChargeAmount", "ram:AppliedTradeAllowanceCharge"]);
        expect(textAt(gross, "ram:ChargeAmount")).toBe("16.00");
        expect(textAt(gross, "ram:AppliedTradeAllowanceCharge/ram:ChargeIndicator/udt:Indicator")).toBe("false");
        expect(textAt(gross, "ram:AppliedTradeAllowanceCharge/ram:ActualAmount")).toBe("1.50");
        expect(textAt(agreement, "ram:NetPriceProductTradePrice/ram:ChargeAmount")).toBe("14.50");
    });

    it("writes the base quantity on the gross price too", () => {
        const invoice: IEInvoice = {
            ...domestic19,
            lines: [{ ...domestic19.lines[0], price: { netPrice: 48.2, grossPrice: 50, discount: 1.8, baseQuantity: 1000 } }],
        };
        const gross = only(findAll(build(invoice), LINE)[0], "ram:SpecifiedLineTradeAgreement/ram:GrossPriceProductTradePrice");
        expect(childNames(gross)).toEqual(["ram:ChargeAmount", "ram:BasisQuantity", "ram:AppliedTradeAllowanceCharge"]);
        expect(textAt(gross, "ram:BasisQuantity")).toBe("1000");
    });

    it("writes the standard identifier as a GlobalID with its scheme and the origin country", () => {
        const product = only(findAll(build(mixedRatesWithFreight), LINE)[1], "ram:SpecifiedTradeProduct");
        expect(childNames(product)).toEqual(["ram:GlobalID", "ram:SellerAssignedID", "ram:Name", "ram:OriginTradeCountry"]);
        expect(only(product, "ram:GlobalID").attributes.schemeID).toBe("0160");
        expect(textAt(product, "ram:GlobalID")).toBe("4012345000016");
        expect(textAt(product, "ram:OriginTradeCountry/ram:ID")).toBe("DE");
    });

    it("writes line allowances inside the line settlement before the line total", () => {
        const settlement = only(findAll(build(mixedRatesWithFreight), LINE)[2], "ram:SpecifiedLineTradeSettlement");
        expect(childNames(settlement)).toEqual(["ram:ApplicableTradeTax", "ram:SpecifiedTradeAllowanceCharge", "ram:SpecifiedTradeSettlementLineMonetarySummation"]);
        const allowance = only(settlement, "ram:SpecifiedTradeAllowanceCharge");
        expect(childNames(allowance)).toEqual(["ram:ChargeIndicator", "ram:CalculationPercent", "ram:BasisAmount", "ram:ActualAmount", "ram:ReasonCode", "ram:Reason"]);
        expect(textAt(allowance, "ram:ChargeIndicator/udt:Indicator")).toBe("false");
        expect(textAt(allowance, "ram:CalculationPercent")).toBe("5.00");
        expect(textAt(allowance, "ram:BasisAmount")).toBe("980.00");
        expect(textAt(allowance, "ram:ActualAmount")).toBe("49.00");
        expect(textAt(allowance, "ram:ReasonCode")).toBe("95");
        expect(textAt(allowance, "ram:Reason")).toBe("Mengenrabatt");
    });

    it("writes line period, order line reference and buyer accounting reference", () => {
        const line = findAll(build(xrechnungPublicBuyer, "xrechnung"), LINE)[1];
        expect(textAt(line, "ram:SpecifiedLineTradeAgreement/ram:BuyerOrderReferencedDocument/ram:LineID")).toBe("2");
        const settlement = only(line, "ram:SpecifiedLineTradeSettlement");
        expect(childNames(settlement)).toEqual([
            "ram:ApplicableTradeTax",
            "ram:BillingSpecifiedPeriod",
            "ram:SpecifiedTradeSettlementLineMonetarySummation",
            "ram:ReceivableSpecifiedTradeAccountingAccount",
        ]);
        expect(textAt(settlement, "ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString")).toBe("20261202");
        expect(textAt(settlement, "ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString")).toBe("20261203");
        expect(textAt(settlement, "ram:ReceivableSpecifiedTradeAccountingAccount/ram:ID")).toBe("4711-0815");
    });

    it("writes a line note", () => {
        const invoice: IEInvoice = { ...domestic19, lines: [{ ...domestic19.lines[0], note: "Lieferung in zwei Kartons" }] };
        const line = findAll(build(invoice), LINE)[0];
        expect(childNames(only(line, "ram:AssociatedDocumentLineDocument"))).toEqual(["ram:LineID", "ram:IncludedNote"]);
        expect(textAt(line, "ram:AssociatedDocumentLineDocument/ram:IncludedNote/ram:Content")).toBe("Lieferung in zwei Kartons");
    });

    it("leaves the rate out for category O", () => {
        const invoice: IEInvoice = { ...domestic19, lines: [{ ...domestic19.lines[0], vatCategory: "O", vatRate: undefined }] };
        const tax = only(findAll(build(invoice), LINE)[0], "ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax");
        expect(childNames(tax)).toEqual(["ram:TypeCode", "ram:CategoryCode"]);
    });
});

describe("buildCii parties", () => {
    it("writes the seller in schema order with legal info, registration, contact, address, e-mail address and tax ids", () => {
        const seller = only(build(domestic19), `${AGREEMENT}/ram:SellerTradeParty`);
        expect(childNames(seller)).toEqual([
            "ram:Name",
            "ram:Description",
            "ram:SpecifiedLegalOrganization",
            "ram:DefinedTradeContact",
            "ram:PostalTradeAddress",
            "ram:URIUniversalCommunication",
            "ram:SpecifiedTaxRegistration",
            "ram:SpecifiedTaxRegistration",
        ]);
        expect(textAt(seller, "ram:Name")).toBe("Druckwerk Hollerbach GmbH");
        expect(textAt(seller, "ram:Description")).toBe("Geschäftsführerin: Erika Beispiel, Amtsgericht Memmingen HRB 12345");
        expect(textAt(seller, "ram:SpecifiedLegalOrganization/ram:ID")).toBe("HRB 12345");
        expect(childNames(only(seller, "ram:DefinedTradeContact"))).toEqual([
            "ram:PersonName",
            "ram:TelephoneUniversalCommunication",
            "ram:EmailURIUniversalCommunication",
        ]);
        expect(textAt(seller, "ram:DefinedTradeContact/ram:TelephoneUniversalCommunication/ram:CompleteNumber")).toBe("+49 8221 123450");
        expect(textAt(seller, "ram:DefinedTradeContact/ram:EmailURIUniversalCommunication/ram:URIID")).toBe("buchhaltung@druckwerk-hollerbach.example");
        expect(childNames(only(seller, "ram:PostalTradeAddress"))).toEqual(["ram:PostcodeCode", "ram:LineOne", "ram:CityName", "ram:CountryID"]);
        expect(textAt(seller, "ram:PostalTradeAddress/ram:CityName")).toBe("Günzburg");
        const uri = only(seller, "ram:URIUniversalCommunication/ram:URIID");
        expect(uri.attributes.schemeID).toBe("EM");
        expect(uri.text).toBe("rechnung@druckwerk-hollerbach.example");
        const registrations = findAll(seller, "ram:SpecifiedTaxRegistration/ram:ID");
        expect(registrations.map((registration) => [registration.attributes.schemeID, registration.text])).toEqual([
            ["VA", "DE123456789"],
            ["FC", "151/815/08156"],
        ]);
    });

    it("writes seller identifiers with a scheme as GlobalID after the plain IDs", () => {
        const invoice: IEInvoice = {
            ...domestic19,
            seller: { ...domestic19.seller, identifiers: [{ id: "4000001000005", schemeId: "0088" }, { id: "LIEF-12" }] },
        };
        const seller = only(build(invoice), `${AGREEMENT}/ram:SellerTradeParty`);
        expect(childNames(seller).slice(0, 3)).toEqual(["ram:ID", "ram:GlobalID", "ram:Name"]);
        expect(textAt(seller, "ram:ID")).toBe("LIEF-12");
        expect(only(seller, "ram:GlobalID").attributes.schemeID).toBe("0088");
    });

    it("writes the buyer with identifier, contact and VAT id", () => {
        const buyer = only(build(intraCommunitySupply), `${AGREEMENT}/ram:BuyerTradeParty`);
        expect(textAt(buyer, "ram:Name")).toBe("Imprimerie Lumière SARL");
        const vat = only(buyer, "ram:SpecifiedTaxRegistration/ram:ID");
        expect(vat.attributes.schemeID).toBe("VA");
        expect(vat.text).toBe("FR32123456789");
        expect(textAt(buyer, "ram:PostalTradeAddress/ram:CountryID")).toBe("FR");
        const domesticBuyer = only(build(domestic19), `${AGREEMENT}/ram:BuyerTradeParty`);
        expect(childNames(domesticBuyer)).toEqual(["ram:ID", "ram:Name", "ram:DefinedTradeContact", "ram:PostalTradeAddress", "ram:URIUniversalCommunication"]);
        expect(textAt(domesticBuyer, "ram:ID")).toBe("K-10023");
    });

    it("writes buyer reference first and the order, contract and project references in schema order", () => {
        const agreement = only(build(xrechnungPublicBuyer, "xrechnung"), AGREEMENT);
        expect(childNames(agreement)).toEqual([
            "ram:BuyerReference",
            "ram:SellerTradeParty",
            "ram:BuyerTradeParty",
            "ram:BuyerOrderReferencedDocument",
            "ram:ContractReferencedDocument",
        ]);
        expect(textAt(agreement, "ram:BuyerReference")).toBe("04011000-12345-03");
        expect(textAt(agreement, "ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID")).toBe("BEST-2026-334");
        expect(textAt(agreement, "ram:ContractReferencedDocument/ram:IssuerAssignedID")).toBe("RV-2025-17");
        const leitweg = only(agreement, "ram:BuyerTradeParty/ram:URIUniversalCommunication/ram:URIID");
        expect(leitweg.attributes.schemeID).toBe("0204");
        expect(leitweg.text).toBe("04011000-12345-03");

        const withProject = only(build({ ...mixedRatesWithFreight, salesOrderReference: "AB-2026-55" }), AGREEMENT);
        expect(childNames(withProject)).toEqual([
            "ram:SellerTradeParty",
            "ram:BuyerTradeParty",
            "ram:SellerOrderReferencedDocument",
            "ram:BuyerOrderReferencedDocument",
            "ram:SpecifiedProcuringProject",
        ]);
        expect(textAt(withProject, "ram:SellerOrderReferencedDocument/ram:IssuerAssignedID")).toBe("AB-2026-55");
        expect(textAt(withProject, "ram:SpecifiedProcuringProject/ram:ID")).toBe("Jubiläum 2027");
        expect(textAt(withProject, "ram:SpecifiedProcuringProject/ram:Name")).toBe("Project reference");
    });

    it("escapes markup characters and reads them back unchanged", () => {
        const xml = buildCii(skontoInvoice, { profile: "en16931" });
        expect(xml).toContain("Schreinerei Holzwurm GmbH &amp; Co. KG");
        expect(xml).toContain("Halle &lt;B&gt;");
        const buyer = only(readXml(xml), `${AGREEMENT}/ram:BuyerTradeParty`);
        expect(textAt(buyer, "ram:Name")).toBe("Schreinerei Holzwurm GmbH & Co. KG");
        expect(textAt(buyer, "ram:PostalTradeAddress/ram:LineTwo")).toBe("Halle <B>");
    });
});

describe("buildCii delivery", () => {
    it("writes the deliver-to party, the delivery date and the despatch advice", () => {
        const delivery = only(build(mixedRatesWithFreight), DELIVERY);
        expect(childNames(delivery)).toEqual(["ram:ShipToTradeParty", "ram:ActualDeliverySupplyChainEvent"]);
        expect(childNames(only(delivery, "ram:ShipToTradeParty"))).toEqual(["ram:Name", "ram:PostalTradeAddress"]);
        expect(textAt(delivery, "ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString")).toBe("20261204");

        const withDespatch = only(build(domestic19), DELIVERY);
        expect(childNames(withDespatch)).toEqual(["ram:ActualDeliverySupplyChainEvent", "ram:DespatchAdviceReferencedDocument"]);
        expect(textAt(withDespatch, "ram:DespatchAdviceReferencedDocument/ram:IssuerAssignedID")).toBe("LS-2026-0815");
    });

    it("writes the deliver-to location id", () => {
        const invoice: IEInvoice = { ...domestic19, delivery: { locationId: { id: "4000001000012", schemeId: "0088" }, date: "2026-12-03" } };
        const party = only(build(invoice), `${DELIVERY}/ram:ShipToTradeParty`);
        expect(childNames(party)).toEqual(["ram:GlobalID"]);
        expect(only(party, "ram:GlobalID").attributes.schemeID).toBe("0088");
    });
});

describe("buildCii settlement", () => {
    it("writes the settlement in schema order with payment means, tax, terms and totals", () => {
        const settlement = only(build(domestic19), SETTLEMENT);
        expect(childNames(settlement)).toEqual([
            "ram:PaymentReference",
            "ram:InvoiceCurrencyCode",
            "ram:SpecifiedTradeSettlementPaymentMeans",
            "ram:ApplicableTradeTax",
            "ram:SpecifiedTradePaymentTerms",
            "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
        ]);
        expect(textAt(settlement, "ram:PaymentReference")).toBe("RE-2026-1001");
        expect(textAt(settlement, "ram:InvoiceCurrencyCode")).toBe("EUR");
        const means = only(settlement, "ram:SpecifiedTradeSettlementPaymentMeans");
        expect(childNames(means)).toEqual(["ram:TypeCode", "ram:PayeePartyCreditorFinancialAccount", "ram:PayeeSpecifiedCreditorFinancialInstitution"]);
        expect(textAt(means, "ram:TypeCode")).toBe("58");
        expect(childNames(only(means, "ram:PayeePartyCreditorFinancialAccount"))).toEqual(["ram:IBANID", "ram:AccountName"]);
        expect(textAt(means, "ram:PayeePartyCreditorFinancialAccount/ram:IBANID")).toBe("DE89370400440532013000");
        expect(textAt(means, "ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID")).toBe("COBADEFFXXX");
        const tax = only(settlement, "ram:ApplicableTradeTax");
        expect(childNames(tax)).toEqual(["ram:CalculatedAmount", "ram:TypeCode", "ram:BasisAmount", "ram:CategoryCode", "ram:RateApplicablePercent"]);
        expect(textAt(tax, "ram:CalculatedAmount")).toBe("139.37");
        expect(textAt(tax, "ram:BasisAmount")).toBe("733.50");
        const terms = only(settlement, "ram:SpecifiedTradePaymentTerms");
        expect(childNames(terms)).toEqual(["ram:Description", "ram:DueDateDateTime"]);
        expect(textAt(terms, "ram:DueDateDateTime/udt:DateTimeString")).toBe("20261221");
        const summation = only(settlement, "ram:SpecifiedTradeSettlementHeaderMonetarySummation");
        expect(childNames(summation)).toEqual(["ram:LineTotalAmount", "ram:TaxBasisTotalAmount", "ram:TaxTotalAmount", "ram:GrandTotalAmount", "ram:DuePayableAmount"]);
        expect(only(summation, "ram:TaxTotalAmount").attributes.currencyID).toBe("EUR");
        expect(textsAt(summation, "ram:LineTotalAmount")).toEqual(["733.50"]);
        expect(textAt(summation, "ram:GrandTotalAmount")).toBe("872.87");
        expect(textAt(summation, "ram:DuePayableAmount")).toBe("872.87");
    });

    it("writes document allowances and charges with their VAT category and all totals", () => {
        const root = build(mixedRatesWithFreight);
        const settlement = only(root, SETTLEMENT);
        expect(childNames(settlement)).toEqual([
            "ram:PaymentReference",
            "ram:InvoiceCurrencyCode",
            "ram:SpecifiedTradeSettlementPaymentMeans",
            "ram:ApplicableTradeTax",
            "ram:ApplicableTradeTax",
            "ram:SpecifiedTradeAllowanceCharge",
            "ram:SpecifiedTradeAllowanceCharge",
            "ram:SpecifiedTradePaymentTerms",
            "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
        ]);
        const [allowance, charge] = findAll(settlement, "ram:SpecifiedTradeAllowanceCharge");
        expect(childNames(allowance)).toEqual([
            "ram:ChargeIndicator",
            "ram:CalculationPercent",
            "ram:BasisAmount",
            "ram:ActualAmount",
            "ram:ReasonCode",
            "ram:Reason",
            "ram:CategoryTradeTax",
        ]);
        expect(textAt(allowance, "ram:ChargeIndicator/udt:Indicator")).toBe("false");
        expect(textAt(allowance, "ram:CategoryTradeTax/ram:RateApplicablePercent")).toBe("7.00");
        expect(textAt(charge, "ram:ChargeIndicator/udt:Indicator")).toBe("true");
        expect(textAt(charge, "ram:ActualAmount")).toBe("45.00");
        expect(textAt(charge, "ram:ReasonCode")).toBe("FC");
        expect(childNames(only(charge, "ram:CategoryTradeTax"))).toEqual(["ram:TypeCode", "ram:CategoryCode", "ram:RateApplicablePercent"]);
        const summation = only(settlement, "ram:SpecifiedTradeSettlementHeaderMonetarySummation");
        expect(childNames(summation)).toEqual([
            "ram:LineTotalAmount",
            "ram:ChargeTotalAmount",
            "ram:AllowanceTotalAmount",
            "ram:TaxBasisTotalAmount",
            "ram:TaxTotalAmount",
            "ram:GrandTotalAmount",
            "ram:DuePayableAmount",
        ]);
        expect(textAt(summation, "ram:ChargeTotalAmount")).toBe("45.00");
        expect(textAt(summation, "ram:AllowanceTotalAmount")).toBe("87.00");
        expect(textAt(summation, "ram:TaxBasisTotalAmount")).toBe("5714.00");
        expect(textAt(summation, "ram:TaxTotalAmount")).toBe("748.10");
    });

    it("writes the exemption reason and its code in schema order", () => {
        const tax = only(build(intraCommunitySupply), `${SETTLEMENT}/ram:ApplicableTradeTax`);
        expect(childNames(tax)).toEqual([
            "ram:CalculatedAmount",
            "ram:TypeCode",
            "ram:ExemptionReason",
            "ram:BasisAmount",
            "ram:CategoryCode",
            "ram:ExemptionReasonCode",
            "ram:RateApplicablePercent",
        ]);
        expect(textAt(tax, "ram:CalculatedAmount")).toBe("0.00");
        expect(textAt(tax, "ram:CategoryCode")).toBe("K");
        expect(textAt(tax, "ram:ExemptionReasonCode")).toBe("VATEX-EU-IC");
        expect(textAt(tax, "ram:RateApplicablePercent")).toBe("0.00");
    });

    it("writes the preceding invoice of a credit note", () => {
        const root = build(creditNote);
        expect(textAt(root, "rsm:ExchangedDocument/ram:TypeCode")).toBe("381");
        const settlement = only(root, SETTLEMENT);
        expect(childNames(settlement)).toEqual([
            "ram:InvoiceCurrencyCode",
            "ram:ApplicableTradeTax",
            "ram:SpecifiedTradePaymentTerms",
            "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
            "ram:InvoiceReferencedDocument",
        ]);
        expect(textAt(settlement, "ram:InvoiceReferencedDocument/ram:IssuerAssignedID")).toBe("RE-2026-1001");
        const date = only(settlement, "ram:InvoiceReferencedDocument/ram:FormattedIssueDateTime/qdt:DateTimeString");
        expect(date.attributes.format).toBe("102");
        expect(date.text).toBe("20261207");
    });

    it("writes a SEPA direct debit with creditor id, debited account and mandate", () => {
        const settlement = only(build(zeroRatePhotovoltaic), SETTLEMENT);
        expect(childNames(settlement)[0]).toBe("ram:CreditorReferenceID");
        expect(textAt(settlement, "ram:CreditorReferenceID")).toBe("DE98ZZZ09999999999");
        const means = only(settlement, "ram:SpecifiedTradeSettlementPaymentMeans");
        expect(childNames(means)).toEqual(["ram:TypeCode", "ram:PayerPartyDebtorFinancialAccount"]);
        expect(textAt(means, "ram:PayerPartyDebtorFinancialAccount/ram:IBANID")).toBe("DE02120300000000202051");
        expect(childNames(only(settlement, "ram:SpecifiedTradePaymentTerms"))).toEqual(["ram:Description", "ram:DueDateDateTime", "ram:DirectDebitMandateID"]);
        expect(textAt(settlement, "ram:SpecifiedTradePaymentTerms/ram:DirectDebitMandateID")).toBe("MANDAT-2026-0042");
    });

    it("writes one payment means per credit transfer account and a payment card", () => {
        const twoAccounts: IEInvoice = {
            ...domestic19,
            paymentInstructions: {
                meansCode: "58",
                meansText: "SEPA-Überweisung",
                creditTransfers: [{ iban: "DE89370400440532013000" }, { iban: "DE02120300000000202051" }],
            },
        };
        const means = findAll(build(twoAccounts), `${SETTLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans`);
        expect(means.length).toBe(2);
        expect(means.map((entry) => textAt(entry, "ram:Information"))).toEqual(["SEPA-Überweisung", "SEPA-Überweisung"]);
        expect(childNames(means[0])).toEqual(["ram:TypeCode", "ram:Information", "ram:PayeePartyCreditorFinancialAccount"]);

        const card: IEInvoice = { ...domestic19, paymentInstructions: { meansCode: "54", paymentCard: { accountNumber: "1234", holderName: "Anna Korn" } } };
        const cardMeans = only(build(card), `${SETTLEMENT}/ram:SpecifiedTradeSettlementPaymentMeans`);
        expect(childNames(cardMeans)).toEqual(["ram:TypeCode", "ram:ApplicableTradeSettlementFinancialCard"]);
        expect(childNames(only(cardMeans, "ram:ApplicableTradeSettlementFinancialCard"))).toEqual(["ram:ID", "ram:CardholderName"]);
    });

    it("writes the invoicing period after the VAT breakdown", () => {
        const settlement = only(build(xrechnungPublicBuyer, "xrechnung"), SETTLEMENT);
        expect(childNames(settlement)).toEqual([
            "ram:PaymentReference",
            "ram:InvoiceCurrencyCode",
            "ram:SpecifiedTradeSettlementPaymentMeans",
            "ram:ApplicableTradeTax",
            "ram:BillingSpecifiedPeriod",
            "ram:SpecifiedTradePaymentTerms",
            "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
        ]);
        expect(textAt(settlement, "ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString")).toBe("20261201");
        expect(textAt(settlement, "ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString")).toBe("20261204");
    });

    it("writes the VAT accounting currency and the tax total in it", () => {
        const invoice: IEInvoice = {
            ...domestic19,
            currency: "CHF",
            taxCurrency: "EUR",
            totals: { ...domestic19.totals, taxTotalInTaxCurrency: 148.27, prepaidAmount: 100, roundingAmount: 0.03, duePayableAmount: 772.9 },
        };
        const settlement = only(build(invoice), SETTLEMENT);
        expect(childNames(settlement).slice(0, 3)).toEqual(["ram:PaymentReference", "ram:TaxCurrencyCode", "ram:InvoiceCurrencyCode"]);
        expect(textAt(settlement, "ram:TaxCurrencyCode")).toBe("EUR");
        const summation = only(settlement, "ram:SpecifiedTradeSettlementHeaderMonetarySummation");
        expect(childNames(summation)).toEqual([
            "ram:LineTotalAmount",
            "ram:TaxBasisTotalAmount",
            "ram:TaxTotalAmount",
            "ram:TaxTotalAmount",
            "ram:RoundingAmount",
            "ram:GrandTotalAmount",
            "ram:TotalPrepaidAmount",
            "ram:DuePayableAmount",
        ]);
        expect(findAll(summation, "ram:TaxTotalAmount").map((amount) => [amount.attributes.currencyID, amount.text])).toEqual([
            ["CHF", "139.37"],
            ["EUR", "148.27"],
        ]);
    });

    it("writes the totals as given and never recomputes them", () => {
        const invoice: IEInvoice = { ...domestic19, totals: { ...domestic19.totals, taxTotal: 999.99 } };
        expect(textAt(build(invoice), `${SUMMATION}/ram:TaxTotalAmount`)).toBe("999.99");
    });
});

describe("buildCii on all fixtures", () => {
    for (const fixture of EINVOICE_FIXTURES) {
        for (const profile of fixture.profiles) {
            it(`writes well-formed XML with one line item per line for ${fixture.name} (${profile})`, () => {
                const root = build(fixture.invoice, profile);
                expect(textAt(root, "rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID")).toBe(profile === "xrechnung" ? GUIDELINE_XRECHNUNG : GUIDELINE_EN16931);
                expect(findAll(root, LINE).length).toBe(fixture.invoice.lines.length);
                expect(findAll(root, `${SETTLEMENT}/ram:ApplicableTradeTax`).length).toBe(fixture.invoice.vatBreakdown.length);
                expect(textAt(root, `${SUMMATION}/ram:DuePayableAmount`)).toBe(fixture.invoice.totals.duePayableAmount.toFixed(2));
            });
        }
    }
});

describe("buildCii refuses data it cannot write", () => {
    it("throws on a malformed date", () => {
        expect(() => buildCii({ ...domestic19, issueDate: "07.12.2026" }, { profile: "en16931" })).toThrow();
    });

    it("throws on an amount that is not a number", () => {
        expect(() => buildCii({ ...domestic19, totals: { ...domestic19.totals, grandTotal: Number.NaN } }, { profile: "en16931" })).toThrow();
    });
});

describe("skontoText", () => {
    it("writes one Skonto line per tier, each closed by a line break", () => {
        expect(skontoText([{ days: 14, percent: 2 }])).toBe("#SKONTO#TAGE=14#PROZENT=2.00#\n");
        expect(skontoText([{ days: 7, percent: 3 }, { days: 14, percent: 2.5, baseAmount: 600 }])).toBe(
            "#SKONTO#TAGE=7#PROZENT=3.00#\n#SKONTO#TAGE=14#PROZENT=2.50#BASISBETRAG=600.00#\n",
        );
    });

    it("returns an empty text for no tiers", () => {
        expect(skontoText([])).toBe("");
    });

    it("refuses days that are not whole and percentages below zero", () => {
        expect(() => skontoText([{ days: 7.5, percent: 2 }])).toThrow();
        expect(() => skontoText([{ days: 7, percent: -2 }])).toThrow();
    });

    it("lands in BT-20 unchanged, line breaks included", () => {
        const root = build(skontoInvoice);
        expect(textAt(root, `${SETTLEMENT}/ram:SpecifiedTradePaymentTerms/ram:Description`)).toBe(
            "#SKONTO#TAGE=7#PROZENT=3.00#\n#SKONTO#TAGE=14#PROZENT=2.00#BASISBETRAG=600.00#\nZahlbar innerhalb von 30 Tagen ohne Abzug.",
        );
    });
});
