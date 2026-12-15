/**
 * @file The input model of the e-invoice core. It follows the semantic model of EN 16931-1 (the BT/BG
 * numbers are noted on each field) and knows nothing about herp records: the caller maps an invoice
 * to it. Amounts are plain numbers with at most two decimals. Totals and the VAT breakdown are taken
 * as given (the source system froze them); the CII builder writes them as they are and the checker
 * verifies them.
 */

/** BT-3 Invoice type code (UNTDID 1001): 380 invoice, 381 credit note, 384 corrected invoice, 386 prepayment invoice. */
export type InvoiceTypeCode = "380" | "381" | "384" | "386";

/**
 * VAT category code (UNTDID 5305, the EN 16931 subset without L and M), used by BT-95, BT-102, BT-118 and BT-151.
 * S standard rate, Z zero rate, E exempt, AE reverse charge, K intra-community supply, G export outside the EU,
 * O not subject to VAT.
 */
export type VatCategoryCode = "S" | "Z" | "E" | "AE" | "K" | "G" | "O";

/** The e-invoice profile: plain EN 16931 (Factur-X / ZUGFeRD EN 16931) or the German CIUS XRechnung 3.0. */
export type EInvoiceProfile = "en16931" | "xrechnung";

/** An ISO calendar date "YYYY-MM-DD". */
export type IsoDate = string;

/** An identifier with an optional scheme (ISO 6523 ICD code, e.g. "0088" for GLN, "0160" for GTIN). */
export interface IIdentifier {
    id: string;
    schemeId?: string;
}

/** BT-34 / BT-49 electronic address with its scheme (CEF EAS code, e.g. "EM" e-mail, "0204" Leitweg-ID). */
export interface IElectronicAddress {
    address: string;
    schemeId: string;
}

/** BG-5 / BG-8 / BG-15 postal address. */
export interface IPostalAddress {
    /** BT-35 / BT-50 / BT-75 */
    line1?: string;
    /** BT-36 / BT-51 / BT-76 */
    line2?: string;
    /** BT-162 / BT-163 / BT-165 */
    line3?: string;
    /** BT-38 / BT-53 / BT-78 */
    postCode?: string;
    /** BT-37 / BT-52 / BT-77 */
    city?: string;
    /** BT-39 / BT-54 / BT-79 */
    countrySubdivision?: string;
    /** BT-40 / BT-55 / BT-80 ISO 3166-1 alpha-2 */
    countryCode: string;
}

/** BG-6 / BG-9 contact. */
export interface IContact {
    /** BT-41 / BT-56 contact point (person or department) */
    name?: string;
    /** BT-42 / BT-57 */
    phone?: string;
    /** BT-43 / BT-58 */
    email?: string;
}

/** BG-4 Seller. */
export interface ISeller {
    /** BT-27 */
    name: string;
    /** BT-28 */
    tradingName?: string;
    /** BT-29 seller identifiers; one with a scheme becomes a GlobalID */
    identifiers?: IIdentifier[];
    /** BT-30 legal registration identifier (e.g. the commercial register number) */
    legalRegistrationId?: IIdentifier;
    /** BT-31 VAT identifier with country prefix */
    vatId?: string;
    /** BT-32 tax registration identifier (German Steuernummer) */
    taxNumber?: string;
    /** BT-33 additional legal information */
    additionalLegalInfo?: string;
    /** BT-34 */
    electronicAddress?: IElectronicAddress;
    /** BG-5 */
    address: IPostalAddress;
    /** BG-6 */
    contact?: IContact;
}

/** BG-7 Buyer. */
export interface IBuyer {
    /** BT-44 */
    name: string;
    /** BT-45 */
    tradingName?: string;
    /** BT-46 buyer identifier; with a scheme it becomes a GlobalID */
    identifier?: IIdentifier;
    /** BT-47 legal registration identifier */
    legalRegistrationId?: IIdentifier;
    /** BT-48 VAT identifier with country prefix */
    vatId?: string;
    /** BT-49 */
    electronicAddress?: IElectronicAddress;
    /** BG-8 */
    address: IPostalAddress;
    /** BG-9 */
    contact?: IContact;
}

/** BG-13 Delivery information. */
export interface IDelivery {
    /** BT-70 */
    partyName?: string;
    /** BT-71 deliver-to location identifier */
    locationId?: IIdentifier;
    /** BT-72 actual delivery date */
    date?: IsoDate;
    /** BG-15 deliver-to address */
    address?: IPostalAddress;
}

/** BG-14 invoicing period / BG-26 invoice line period. */
export interface IPeriod {
    /** BT-73 / BT-134 */
    start?: IsoDate;
    /** BT-74 / BT-135 */
    end?: IsoDate;
}

/** BG-1 invoice note. */
export interface INote {
    /** BT-22 */
    text: string;
    /** BT-21 subject code (UNTDID 4451, e.g. "REG" regulatory information, "AAI" general information) */
    subjectCode?: string;
}

/** BG-3 preceding invoice reference. */
export interface IPrecedingInvoice {
    /** BT-25 */
    number: string;
    /** BT-26 */
    issueDate?: IsoDate;
}

/** BG-17 credit transfer. */
export interface ICreditTransfer {
    /** BT-84 payment account identifier (IBAN) */
    iban: string;
    /** BT-85 */
    accountName?: string;
    /** BT-86 payment service provider identifier (BIC) */
    bic?: string;
}

/** BG-18 payment card information. */
export interface IPaymentCard {
    /** BT-87 primary account number, at most the first 6 and last 4 digits */
    accountNumber: string;
    /** BT-88 */
    holderName?: string;
}

/** BG-19 direct debit. */
export interface IDirectDebit {
    /** BT-89 mandate reference identifier */
    mandateReference: string;
    /** BT-90 bank assigned creditor identifier (Gläubiger-ID) */
    creditorId: string;
    /** BT-91 debited account identifier (IBAN of the buyer) */
    debitedIban: string;
}

/** BG-16 payment instructions. */
export interface IPaymentInstructions {
    /** BT-81 payment means type code (UNTDID 4461): 58 SEPA credit transfer, 59 SEPA direct debit, 30 credit transfer, 10 cash, 48/54/55 card … */
    meansCode: string;
    /** BT-82 */
    meansText?: string;
    /** BT-83 remittance information */
    remittanceInformation?: string;
    /** BG-17 one entry per account */
    creditTransfers?: ICreditTransfer[];
    /** BG-18 */
    paymentCard?: IPaymentCard;
    /** BG-19 */
    directDebit?: IDirectDebit;
}

/** BG-20 document level allowance / BG-21 document level charge. */
export interface IAllowanceCharge {
    /** BT-92 / BT-99 */
    amount: number;
    /** BT-93 / BT-100 */
    baseAmount?: number;
    /** BT-94 / BT-101 */
    percent?: number;
    /** BT-95 / BT-102 */
    vatCategory: VatCategoryCode;
    /** BT-96 / BT-103, left out for category O */
    vatRate?: number;
    /** BT-97 / BT-104 */
    reason?: string;
    /** BT-98 (UNTDID 5189) / BT-105 (UNTDID 7161) */
    reasonCode?: string;
}

/** BG-27 invoice line allowance / BG-28 invoice line charge. */
export interface ILineAllowanceCharge {
    /** BT-136 / BT-141 */
    amount: number;
    /** BT-137 / BT-142 */
    baseAmount?: number;
    /** BT-138 / BT-143 */
    percent?: number;
    /** BT-139 / BT-144 */
    reason?: string;
    /** BT-140 (UNTDID 5189) / BT-145 (UNTDID 7161) */
    reasonCode?: string;
}

/** BG-29 price details. */
export interface ILinePrice {
    /** BT-146 item net price (after the price discount, without VAT), up to 4 decimals */
    netPrice: number;
    /** BT-148 item gross price: the price BEFORE the price discount, still without VAT */
    grossPrice?: number;
    /** BT-147 item price discount per base quantity (gross price - net price) */
    discount?: number;
    /** BT-149 item price base quantity; the unit (BT-150) is the line's unit */
    baseQuantity?: number;
}

/** BG-32 item attribute. */
export interface IItemAttribute {
    /** BT-160 */
    name: string;
    /** BT-161 */
    value: string;
}

/** BG-31 item information. */
export interface IItem {
    /** BT-153 */
    name: string;
    /** BT-154 */
    description?: string;
    /** BT-155 seller's item identifier (SKU) */
    sellerId?: string;
    /** BT-156 buyer's item identifier */
    buyerId?: string;
    /** BT-157 standard identifier with scheme, e.g. GTIN with "0160" */
    standardId?: IIdentifier;
    /** BT-159 country of origin, ISO 3166-1 alpha-2 */
    originCountry?: string;
    /** BG-32 */
    attributes?: IItemAttribute[];
}

/** BG-25 invoice line. */
export interface IInvoiceLine {
    /** BT-126 line identifier */
    id: string;
    /** BT-127 line note */
    note?: string;
    /** BT-129 invoiced quantity, up to 4 decimals */
    quantity: number;
    /** BT-130 unit of measure code (UN/ECE Rec 20/21), see units.ts */
    unitCode: string;
    /** BT-131 line net amount: quantity x net price / base quantity + line charges - line allowances */
    netAmount: number;
    /** BT-132 referenced purchase order line */
    orderLineReference?: string;
    /** BT-133 buyer accounting reference */
    buyerAccountingReference?: string;
    /** BG-26 */
    period?: IPeriod;
    /** BG-27 */
    allowances?: ILineAllowanceCharge[];
    /** BG-28 */
    charges?: ILineAllowanceCharge[];
    /** BG-29 */
    price: ILinePrice;
    /** BT-151 */
    vatCategory: VatCategoryCode;
    /** BT-152, left out for category O */
    vatRate?: number;
    /** BG-31 */
    item: IItem;
}

/** BG-22 document totals, as frozen by the source system. */
export interface IDocumentTotals {
    /** BT-106 sum of invoice line net amounts */
    lineTotal: number;
    /** BT-107 sum of document level allowances */
    allowanceTotal?: number;
    /** BT-108 sum of document level charges */
    chargeTotal?: number;
    /** BT-109 invoice total without VAT */
    taxBasisTotal: number;
    /** BT-110 invoice total VAT amount */
    taxTotal: number;
    /** BT-111 invoice total VAT amount in the VAT accounting currency (BT-6) */
    taxTotalInTaxCurrency?: number;
    /** BT-112 invoice total with VAT */
    grandTotal: number;
    /** BT-113 paid amount (prepayments) */
    prepaidAmount?: number;
    /** BT-114 rounding amount */
    roundingAmount?: number;
    /** BT-115 amount due for payment */
    duePayableAmount: number;
}

/** BG-23 VAT breakdown, one per category and rate. */
export interface IVatBreakdown {
    /** BT-118 */
    category: VatCategoryCode;
    /** BT-119, left out for category O (XRechnung wants it always, BR-DE-14: use 0 there) */
    rate?: number;
    /** BT-116 */
    taxableAmount: number;
    /** BT-117 */
    taxAmount: number;
    /** BT-120 exemption reason text */
    exemptionReason?: string;
    /** BT-121 exemption reason code (VATEX, e.g. "VATEX-EU-IC") */
    exemptionReasonCode?: string;
}

/** An e-invoice after EN 16931 (BT-24 and BT-23 come from the profile chosen when building). */
export interface IEInvoice {
    /** BT-1 invoice number */
    number: string;
    /** BT-2 issue date */
    issueDate: IsoDate;
    /** BT-3 */
    typeCode: InvoiceTypeCode;
    /** BT-5 invoice currency (ISO 4217) */
    currency: string;
    /** BT-6 VAT accounting currency, only when it differs from BT-5 */
    taxCurrency?: string;
    /** BT-9 payment due date */
    dueDate?: IsoDate;
    /** BT-10 buyer reference (the Leitweg-ID for German public buyers) */
    buyerReference?: string;
    /** BT-11 project reference */
    projectReference?: string;
    /** BT-12 contract reference */
    contractReference?: string;
    /** BT-13 purchase order reference */
    orderReference?: string;
    /** BT-14 sales order reference */
    salesOrderReference?: string;
    /** BT-16 despatch advice reference (delivery note number) */
    despatchAdviceReference?: string;
    /** BT-20 payment terms; Skonto lines are built with skontoText() */
    paymentTermsText?: string;
    /** BG-1 */
    notes?: INote[];
    /** BG-3 */
    precedingInvoices?: IPrecedingInvoice[];
    /** BG-4 */
    seller: ISeller;
    /** BG-7 */
    buyer: IBuyer;
    /** BG-13 */
    delivery?: IDelivery;
    /** BG-14 */
    invoicingPeriod?: IPeriod;
    /** BG-16 */
    paymentInstructions?: IPaymentInstructions;
    /** BG-20 */
    allowances?: IAllowanceCharge[];
    /** BG-21 */
    charges?: IAllowanceCharge[];
    /** BG-22 */
    totals: IDocumentTotals;
    /** BG-23 */
    vatBreakdown: IVatBreakdown[];
    /** BG-25 */
    lines: IInvoiceLine[];
}

/** One Skonto (cash discount) tier for BT-20, see skontoText(). */
export interface ISkontoTerm {
    /** days after the issue date */
    days: number;
    /** discount in percent, e.g. 2 for 2 % */
    percent: number;
    /** only when the discount does not apply to the whole amount due (BT-115) */
    baseAmount?: number;
}

/** A finding of checkInvoice(). */
export interface IEInvoiceFinding {
    /** the business rule id, e.g. "BR-CO-10", "BR-DE-15"; checks of this library start with "HERP-" */
    rule: string;
    severity: "error" | "warning";
    message: string;
    /** path into the IEInvoice, e.g. "lines[2].netAmount" */
    path?: string;
}
