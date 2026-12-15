import { formatAmount, formatDate, formatPercent, formatQuantity, formatUnitPrice } from "./format.js";
import type {
    EInvoiceProfile,
    IAllowanceCharge,
    IBuyer,
    IContact,
    IDelivery,
    IEInvoice,
    IIdentifier,
    IInvoiceLine,
    ILineAllowanceCharge,
    IPaymentInstructions,
    IPeriod,
    IPostalAddress,
    ISeller,
    ISkontoTerm,
    IVatBreakdown,
    VatCategoryCode,
} from "./model.js";
import { el, keep, leaf, serializeXml, type IXmlElement, type XmlChild } from "./xml.js";

/**
 * @file Builds the UN/CEFACT Cross Industry Invoice (CII, D16B) of an IEInvoice for the profiles EN 16931
 * (Factur-X / ZUGFeRD EN 16931) and XRechnung 3.0. The element order follows the CII D16B schema. The
 * builder writes the totals and the VAT breakdown as given and never recomputes them; checkInvoice()
 * verifies them. It throws only when a value cannot be written at all (a malformed date, a number that is
 * not finite). Also provides skontoText() for the Skonto syntax of BT-20.
 */

/** BT-24 of plain EN 16931 (Factur-X / ZUGFeRD profile EN 16931). */
export const GUIDELINE_EN16931 = "urn:cen.eu:en16931:2017";
/** BT-24 of XRechnung 3.0. */
export const GUIDELINE_XRECHNUNG = "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0";
/** BT-23 the business process XRechnung requires (PEPPOL-EN16931-R001). */
export const BUSINESS_PROCESS_PEPPOL_BILLING = "urn:fdc:peppol.eu:2017:poacc:billing:01:1.0";

const NAMESPACES: Array<[string, string]> = [
    ["xmlns:rsm", "urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"],
    ["xmlns:qdt", "urn:un:unece:uncefact:data:standard:QualifiedDataType:100"],
    ["xmlns:ram", "urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"],
    ["xmlns:udt", "urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"],
];

export interface IBuildCiiOptions {
    profile: EInvoiceProfile;
}

// ---- small element helpers -------------------------------------------------------------------------

function amount(name: string, value: number | undefined, attributes?: Record<string, string | undefined>): IXmlElement | null {
    return value === undefined ? null : leaf(name, formatAmount(value), attributes);
}

function unitPrice(name: string, value: number | undefined): IXmlElement | null {
    return value === undefined ? null : leaf(name, formatUnitPrice(value));
}

function percent(name: string, value: number | undefined): IXmlElement | null {
    return value === undefined ? null : leaf(name, formatPercent(value));
}

/** A date in format 102 inside its container, e.g. ram:IssueDateTime/udt:DateTimeString. */
function dateTime(name: string, date: string | undefined, type: "udt" | "qdt" = "udt"): IXmlElement | null {
    return date === undefined ? null : keep(name, leaf(`${type}:DateTimeString`, formatDate(date), { format: "102" }));
}

function indicator(isCharge: boolean): IXmlElement {
    return keep("ram:ChargeIndicator", leaf("udt:Indicator", isCharge ? "true" : "false"));
}

/** BT-29 / BT-46 / BT-71: identifiers without a scheme become ram:ID, those with one ram:GlobalID (the schema wants all IDs first). */
function identifiers(list: Array<IIdentifier | undefined>): XmlChild[] {
    const present = list.filter((entry): entry is IIdentifier => entry !== undefined);
    return [
        ...present.filter((entry) => !entry.schemeId).map((entry) => leaf("ram:ID", entry.id)),
        ...present.filter((entry) => entry.schemeId).map((entry) => leaf("ram:GlobalID", entry.id, { schemeID: entry.schemeId })),
    ];
}

function address(name: string, value: IPostalAddress | undefined): IXmlElement | null {
    if (!value) {
        return null;
    }
    return el(
        name,
        leaf("ram:PostcodeCode", value.postCode),
        leaf("ram:LineOne", value.line1),
        leaf("ram:LineTwo", value.line2),
        leaf("ram:LineThree", value.line3),
        leaf("ram:CityName", value.city),
        leaf("ram:CountryID", value.countryCode),
        leaf("ram:CountrySubDivisionName", value.countrySubdivision),
    );
}

function contact(value: IContact | undefined): IXmlElement | null {
    if (!value) {
        return null;
    }
    return el(
        "ram:DefinedTradeContact",
        leaf("ram:PersonName", value.name),
        el("ram:TelephoneUniversalCommunication", leaf("ram:CompleteNumber", value.phone)),
        el("ram:EmailURIUniversalCommunication", leaf("ram:URIID", value.email)),
    );
}

function electronicAddress(value: { address: string; schemeId: string } | undefined): IXmlElement | null {
    return value ? el("ram:URIUniversalCommunication", leaf("ram:URIID", value.address, { schemeID: value.schemeId })) : null;
}

function taxRegistration(id: string | undefined, scheme: "VA" | "FC"): IXmlElement | null {
    return el("ram:SpecifiedTaxRegistration", leaf("ram:ID", id, { schemeID: scheme }));
}

function legalOrganization(registration: IIdentifier | undefined, tradingName: string | undefined): IXmlElement | null {
    return el(
        "ram:SpecifiedLegalOrganization",
        leaf("ram:ID", registration?.id, { schemeID: registration?.schemeId }),
        leaf("ram:TradingBusinessName", tradingName),
    );
}

function period(name: string, value: IPeriod | undefined): IXmlElement | null {
    if (!value) {
        return null;
    }
    return el(name, dateTime("ram:StartDateTime", value.start), dateTime("ram:EndDateTime", value.end));
}

function tradeTax(name: string, category: VatCategoryCode, rate: number | undefined): IXmlElement {
    return keep(name, leaf("ram:TypeCode", "VAT"), leaf("ram:CategoryCode", category), percent("ram:RateApplicablePercent", rate));
}

function documentReference(name: string, id: string | undefined): IXmlElement | null {
    return el(name, leaf("ram:IssuerAssignedID", id));
}

// ---- document parts ----------------------------------------------------------------------------------

function exchangedDocumentContext(profile: EInvoiceProfile): IXmlElement {
    return keep(
        "rsm:ExchangedDocumentContext",
        profile === "xrechnung" ? keep("ram:BusinessProcessSpecifiedDocumentContextParameter", leaf("ram:ID", BUSINESS_PROCESS_PEPPOL_BILLING)) : null,
        keep("ram:GuidelineSpecifiedDocumentContextParameter", leaf("ram:ID", profile === "xrechnung" ? GUIDELINE_XRECHNUNG : GUIDELINE_EN16931)),
    );
}

function exchangedDocument(invoice: IEInvoice): IXmlElement {
    return keep(
        "rsm:ExchangedDocument",
        leaf("ram:ID", invoice.number),
        leaf("ram:TypeCode", invoice.typeCode),
        dateTime("ram:IssueDateTime", invoice.issueDate),
        (invoice.notes ?? []).map((note) => el("ram:IncludedNote", leaf("ram:Content", note.text), leaf("ram:SubjectCode", note.subjectCode))),
    );
}

function lineAllowanceCharge(entry: ILineAllowanceCharge, isCharge: boolean): IXmlElement {
    return keep(
        "ram:SpecifiedTradeAllowanceCharge",
        indicator(isCharge),
        percent("ram:CalculationPercent", entry.percent),
        amount("ram:BasisAmount", entry.baseAmount),
        amount("ram:ActualAmount", entry.amount),
        leaf("ram:ReasonCode", entry.reasonCode),
        leaf("ram:Reason", entry.reason),
    );
}

function line(entry: IInvoiceLine): IXmlElement {
    const { price, item } = entry;
    const basisQuantity = price.baseQuantity === undefined ? null : leaf("ram:BasisQuantity", formatQuantity(price.baseQuantity), { unitCode: entry.unitCode });
    return keep(
        "ram:IncludedSupplyChainTradeLineItem",
        keep("ram:AssociatedDocumentLineDocument", leaf("ram:LineID", entry.id), el("ram:IncludedNote", leaf("ram:Content", entry.note))),
        keep(
            "ram:SpecifiedTradeProduct",
            item.standardId ? leaf("ram:GlobalID", item.standardId.id, { schemeID: item.standardId.schemeId }) : null,
            leaf("ram:SellerAssignedID", item.sellerId),
            leaf("ram:BuyerAssignedID", item.buyerId),
            leaf("ram:Name", item.name),
            leaf("ram:Description", item.description),
            (item.attributes ?? []).map((attribute) =>
                el("ram:ApplicableProductCharacteristic", leaf("ram:Description", attribute.name), leaf("ram:Value", attribute.value)),
            ),
            el("ram:OriginTradeCountry", leaf("ram:ID", item.originCountry)),
        ),
        keep(
            "ram:SpecifiedLineTradeAgreement",
            el("ram:BuyerOrderReferencedDocument", leaf("ram:LineID", entry.orderLineReference)),
            price.grossPrice === undefined
                ? null
                : keep(
                    "ram:GrossPriceProductTradePrice",
                    unitPrice("ram:ChargeAmount", price.grossPrice),
                    basisQuantity,
                    price.discount === undefined
                        ? null
                        : keep("ram:AppliedTradeAllowanceCharge", indicator(false), unitPrice("ram:ActualAmount", price.discount)),
                ),
            keep("ram:NetPriceProductTradePrice", unitPrice("ram:ChargeAmount", price.netPrice), basisQuantity),
        ),
        keep("ram:SpecifiedLineTradeDelivery", leaf("ram:BilledQuantity", formatQuantity(entry.quantity), { unitCode: entry.unitCode })),
        keep(
            "ram:SpecifiedLineTradeSettlement",
            tradeTax("ram:ApplicableTradeTax", entry.vatCategory, entry.vatRate),
            period("ram:BillingSpecifiedPeriod", entry.period),
            (entry.allowances ?? []).map((allowance) => lineAllowanceCharge(allowance, false)),
            (entry.charges ?? []).map((charge) => lineAllowanceCharge(charge, true)),
            keep("ram:SpecifiedTradeSettlementLineMonetarySummation", amount("ram:LineTotalAmount", entry.netAmount)),
            el("ram:ReceivableSpecifiedTradeAccountingAccount", leaf("ram:ID", entry.buyerAccountingReference)),
        ),
    );
}

function sellerParty(seller: ISeller): IXmlElement {
    return keep(
        "ram:SellerTradeParty",
        identifiers(seller.identifiers ?? []),
        leaf("ram:Name", seller.name),
        leaf("ram:Description", seller.additionalLegalInfo),
        legalOrganization(seller.legalRegistrationId, seller.tradingName),
        contact(seller.contact),
        address("ram:PostalTradeAddress", seller.address),
        electronicAddress(seller.electronicAddress),
        taxRegistration(seller.vatId, "VA"),
        taxRegistration(seller.taxNumber, "FC"),
    );
}

function buyerParty(buyer: IBuyer): IXmlElement {
    return keep(
        "ram:BuyerTradeParty",
        identifiers([buyer.identifier]),
        leaf("ram:Name", buyer.name),
        legalOrganization(buyer.legalRegistrationId, buyer.tradingName),
        contact(buyer.contact),
        address("ram:PostalTradeAddress", buyer.address),
        electronicAddress(buyer.electronicAddress),
        taxRegistration(buyer.vatId, "VA"),
    );
}

function headerAgreement(invoice: IEInvoice): IXmlElement {
    return keep(
        "ram:ApplicableHeaderTradeAgreement",
        leaf("ram:BuyerReference", invoice.buyerReference),
        sellerParty(invoice.seller),
        buyerParty(invoice.buyer),
        documentReference("ram:SellerOrderReferencedDocument", invoice.salesOrderReference),
        documentReference("ram:BuyerOrderReferencedDocument", invoice.orderReference),
        documentReference("ram:ContractReferencedDocument", invoice.contractReference),
        // BT-11; the CII schema needs a project name, EN 16931 has none, so the usual placeholder is written.
        invoice.projectReference?.trim()
            ? keep("ram:SpecifiedProcuringProject", leaf("ram:ID", invoice.projectReference), leaf("ram:Name", "Project reference"))
            : null,
    );
}

function headerDelivery(delivery: IDelivery | undefined, despatchAdviceReference: string | undefined): IXmlElement {
    // The schema needs this element even when it is empty.
    return keep(
        "ram:ApplicableHeaderTradeDelivery",
        delivery
            ? el(
                "ram:ShipToTradeParty",
                identifiers([delivery.locationId]),
                leaf("ram:Name", delivery.partyName),
                address("ram:PostalTradeAddress", delivery.address),
            )
            : null,
        delivery?.date === undefined ? null : keep("ram:ActualDeliverySupplyChainEvent", dateTime("ram:OccurrenceDateTime", delivery.date)),
        documentReference("ram:DespatchAdviceReferencedDocument", despatchAdviceReference),
    );
}

/** BG-16: one payment means per credit transfer account; card and direct debit go on the first one. */
function paymentMeans(instructions: IPaymentInstructions | undefined): IXmlElement[] {
    if (!instructions) {
        return [];
    }
    const transfers = instructions.creditTransfers ?? [];
    const accounts = transfers.length > 0 ? transfers : [undefined];
    return accounts.map((account, index) => keep(
        "ram:SpecifiedTradeSettlementPaymentMeans",
        leaf("ram:TypeCode", instructions.meansCode),
        leaf("ram:Information", instructions.meansText),
        index === 0 && instructions.paymentCard
            ? el("ram:ApplicableTradeSettlementFinancialCard", leaf("ram:ID", instructions.paymentCard.accountNumber), leaf("ram:CardholderName", instructions.paymentCard.holderName))
            : null,
        index === 0 && instructions.directDebit
            ? el("ram:PayerPartyDebtorFinancialAccount", leaf("ram:IBANID", instructions.directDebit.debitedIban))
            : null,
        account ? el("ram:PayeePartyCreditorFinancialAccount", leaf("ram:IBANID", account.iban), leaf("ram:AccountName", account.accountName)) : null,
        account ? el("ram:PayeeSpecifiedCreditorFinancialInstitution", leaf("ram:BICID", account.bic)) : null,
    ));
}

function vatBreakdown(entry: IVatBreakdown): IXmlElement {
    return keep(
        "ram:ApplicableTradeTax",
        amount("ram:CalculatedAmount", entry.taxAmount),
        leaf("ram:TypeCode", "VAT"),
        leaf("ram:ExemptionReason", entry.exemptionReason),
        amount("ram:BasisAmount", entry.taxableAmount),
        leaf("ram:CategoryCode", entry.category),
        leaf("ram:ExemptionReasonCode", entry.exemptionReasonCode),
        percent("ram:RateApplicablePercent", entry.rate),
    );
}

function documentAllowanceCharge(entry: IAllowanceCharge, isCharge: boolean): IXmlElement {
    return keep(
        "ram:SpecifiedTradeAllowanceCharge",
        indicator(isCharge),
        percent("ram:CalculationPercent", entry.percent),
        amount("ram:BasisAmount", entry.baseAmount),
        amount("ram:ActualAmount", entry.amount),
        leaf("ram:ReasonCode", entry.reasonCode),
        leaf("ram:Reason", entry.reason),
        tradeTax("ram:CategoryTradeTax", entry.vatCategory, entry.vatRate),
    );
}

function headerSettlement(invoice: IEInvoice): IXmlElement {
    const { totals } = invoice;
    const payment = invoice.paymentInstructions;
    return keep(
        "ram:ApplicableHeaderTradeSettlement",
        leaf("ram:CreditorReferenceID", payment?.directDebit?.creditorId),
        leaf("ram:PaymentReference", payment?.remittanceInformation),
        leaf("ram:TaxCurrencyCode", invoice.taxCurrency),
        leaf("ram:InvoiceCurrencyCode", invoice.currency),
        paymentMeans(payment),
        invoice.vatBreakdown.map(vatBreakdown),
        period("ram:BillingSpecifiedPeriod", invoice.invoicingPeriod),
        (invoice.allowances ?? []).map((allowance) => documentAllowanceCharge(allowance, false)),
        (invoice.charges ?? []).map((charge) => documentAllowanceCharge(charge, true)),
        el(
            "ram:SpecifiedTradePaymentTerms",
            leaf("ram:Description", invoice.paymentTermsText),
            dateTime("ram:DueDateDateTime", invoice.dueDate),
            leaf("ram:DirectDebitMandateID", payment?.directDebit?.mandateReference),
        ),
        keep(
            "ram:SpecifiedTradeSettlementHeaderMonetarySummation",
            amount("ram:LineTotalAmount", totals.lineTotal),
            amount("ram:ChargeTotalAmount", totals.chargeTotal),
            amount("ram:AllowanceTotalAmount", totals.allowanceTotal),
            amount("ram:TaxBasisTotalAmount", totals.taxBasisTotal),
            amount("ram:TaxTotalAmount", totals.taxTotal, { currencyID: invoice.currency }),
            invoice.taxCurrency ? amount("ram:TaxTotalAmount", totals.taxTotalInTaxCurrency, { currencyID: invoice.taxCurrency }) : null,
            amount("ram:RoundingAmount", totals.roundingAmount),
            amount("ram:GrandTotalAmount", totals.grandTotal),
            amount("ram:TotalPrepaidAmount", totals.prepaidAmount),
            amount("ram:DuePayableAmount", totals.duePayableAmount),
        ),
        (invoice.precedingInvoices ?? []).map((preceding) => el(
            "ram:InvoiceReferencedDocument",
            leaf("ram:IssuerAssignedID", preceding.number),
            dateTime("ram:FormattedIssueDateTime", preceding.issueDate, "qdt"),
        )),
    );
}

// ---- public API --------------------------------------------------------------------------------------

/** The CII XML (UTF-8, with XML declaration) of the invoice for the given profile. */
export function buildCii(invoice: IEInvoice, options: IBuildCiiOptions): string {
    const root = keep(
        "rsm:CrossIndustryInvoice",
        exchangedDocumentContext(options.profile),
        exchangedDocument(invoice),
        keep(
            "rsm:SupplyChainTradeTransaction",
            invoice.lines.map(line),
            headerAgreement(invoice),
            headerDelivery(invoice.delivery, invoice.despatchAdviceReference),
            headerSettlement(invoice),
        ),
    );
    root.attributes = NAMESPACES;
    return serializeXml(root);
}

/**
 * The Skonto lines for BT-20 in the syntax of XRechnung (also recommended for ZUGFeRD):
 * "#SKONTO#TAGE=14#PROZENT=2.00#" plus "BASISBETRAG=…#" when the discount does not apply to the whole
 * amount due. Every line ends with a line break, as BR-DE-18 requires; free text may follow.
 */
export function skontoText(terms: ISkontoTerm[]): string {
    return terms.map((term) => {
        if (!Number.isInteger(term.days) || term.days < 0) {
            throw new Error(`Skonto days must be a whole number >= 0, got ${String(term.days)}`);
        }
        if (!Number.isFinite(term.percent) || term.percent < 0) {
            throw new Error(`Skonto percent must be a number >= 0, got ${String(term.percent)}`);
        }
        const base = term.baseAmount === undefined ? "" : `BASISBETRAG=${formatAmount(term.baseAmount)}#`;
        return `#SKONTO#TAGE=${String(term.days)}#PROZENT=${formatPercent(term.percent)}#${base}\n`;
    }).join("");
}
