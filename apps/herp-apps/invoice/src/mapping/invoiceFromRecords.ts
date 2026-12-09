import type {
    EInvoiceProfile, IAllowanceCharge, IContact, IDelivery, IEInvoice, IEInvoiceAttachment, IEInvoiceFinding, IInvoiceLine,
    ILineAllowanceCharge, IPaymentInstructions, IPostalAddress, IVatBreakdown, InvoiceTypeCode, VatCategoryCode,
} from "../einvoice/index.js";
import {
    buildCii, buildFacturXXmp, checkInvoice, eInvoiceAttachment, facturXXmpOptions, netPriceFromLine, skontoText, uneceUnitCode,
} from "../einvoice/index.js";
import { asNumber, asRecord, asString, measureAmount, measureUnit } from "../nodes/host.js";

/**
 * @file The bridge from an invoice record to the e-invoice model: number, type and date of the invoice
 * and everything its document states (`document`: seller, buyer, lines, charges, VAT breakdown, totals)
 * become an IEInvoice, and eInvoiceOf() runs the checker and builds XML, XMP and the attachment for
 * the pdf app. Values are taken as the document froze them and never recalculated. herp stores percentages as fractions (0.19), the model wants percent (19). A
 * credit note stored with negative amounts is stated with positive ones, as EN 16931 wants for type 381.
 */

/** How the profile is chosen: by the buyer reference (auto), or fixed. */
export type ProfileSetting = "auto" | EInvoiceProfile;

/** A finding as the invoice stores it (the document invoiceCheck). */
export interface IInvoiceCheck {
    checkRule: string;
    checkSeverity: "error" | "warning";
    checkMessage: string;
}

export interface IMappedInvoice {
    invoice: IEInvoice;
    /** What the mapping itself could not express (an unknown unit), as e-invoice findings. */
    findings: IEInvoiceFinding[];
}

export interface IEInvoiceResult {
    valid: boolean;
    profile: EInvoiceProfile;
    /** The CII XML, empty when the invoice is not valid. */
    xml: string;
    /** factur-x.xml or xrechnung.xml */
    filename: string;
    /** The Factur-X descriptions for the PDF's XMP. */
    xmp: string;
    /** The XML as the createPdf node embeds it, empty when the invoice is not valid. */
    attachments: IEInvoiceAttachment[];
    checks: IInvoiceCheck[];
}

const TYPE_CODES: Record<string, InvoiceTypeCode> = {
    invoice: "380", creditNote: "381", correction: "384", prepayment: "386", partial: "380",
};

const MEANS_CODES: Record<string, string> = {
    sepaCreditTransfer: "58", sepaDirectDebit: "59", creditTransfer: "30", cash: "10", bankCard: "48", creditCard: "54",
};

const CATEGORIES = new Set<VatCategoryCode>(["S", "Z", "E", "AE", "K", "G", "O"]);

/** A Leitweg-ID: coarse address (2-12 digits), optional fine address, two check digits. */
const LEITWEG_ID = /^[0-9]{2,12}(-[0-9A-Za-z]{1,30})?-[0-9]{2}$/;

/** XRechnung for a buyer reference that is a Leitweg-ID, EN 16931 otherwise; a fixed setting wins. */
export function profileFor(setting: ProfileSetting, buyerReference: string | undefined): EInvoiceProfile {
    if (setting !== "auto") {
        return setting;
    }
    return buyerReference !== undefined && LEITWEG_ID.test(buyerReference.trim()) ? "xrechnung" : "en16931";
}

/** Commercial rounding to cents. */
function round2(value: number): number {
    return Math.round((value + Number.EPSILON * Math.sign(value)) * 100) / 100;
}

/** A fraction as percent with at most four decimals: 0.19 -> 19. */
function percent(fraction: number | undefined): number | undefined {
    return fraction === undefined ? undefined : Math.round(fraction * 1_000_000) / 10_000;
}

function date(value: unknown): string | undefined {
    const text = asString(value);
    return text ? text.slice(0, 10) : undefined;
}

function category(value: unknown): VatCategoryCode {
    const code = asString(value);
    return code !== undefined && CATEGORIES.has(code as VatCategoryCode) ? (code as VatCategoryCode) : "S";
}

/** The rate of a category: none for O, except XRechnung which wants 0 there (BR-DE-14). */
function rateOf(vatCategory: VatCategoryCode, fraction: unknown, profile: EInvoiceProfile): number | undefined {
    if (vatCategory === "O") {
        return profile === "xrechnung" ? 0 : undefined;
    }
    return percent(asNumber(fraction)) ?? 0;
}

function address(party: Record<string, unknown> | undefined): IPostalAddress {
    return {
        line1: asString(party?.partyAddressLine1),
        line2: asString(party?.partyAddressLine2),
        postCode: asString(party?.partyPostalCode),
        city: asString(party?.partyCity),
        countryCode: (asString(party?.partyCountryCode) ?? "DE").toUpperCase(),
    };
}

function hasAddress(party: Record<string, unknown> | undefined): boolean {
    return ["partyAddressLine1", "partyPostalCode", "partyCity", "partyCountryCode"].some((key) => asString(party?.[key]) !== undefined);
}

function contact(name: unknown, phone: unknown, email: unknown): IContact | undefined {
    const result: IContact = { name: asString(name), phone: asString(phone), email: asString(email) };
    return result.name || result.phone || result.email ? result : undefined;
}

function records(value: unknown): Array<Record<string, unknown>> {
    return Array.isArray(value) ? value.map(asRecord).filter((entry): entry is Record<string, unknown> => entry !== undefined) : [];
}

/** The document of an invoice record: what the invoice states. Empty for an invoice that has none yet. */
function documentOf(record: Record<string, unknown>): Record<string, unknown> {
    return asRecord(record.document) ?? {};
}

/** The invoice record as an e-invoice: its number, type and date, and everything its document states. */
export function invoiceFromRecords(record: Record<string, unknown>, profile: EInvoiceProfile): IMappedInvoice {
    const document = documentOf(record);
    const totals = asRecord(document.totals) ?? {};
    const seller = asRecord(document.seller) ?? {};
    const findings: IEInvoiceFinding[] = [];
    const typeCode = TYPE_CODES[asString(record.invoiceType) ?? "invoice"] ?? "380";
    const grand = measureAmount(totals.grossTotal) ?? 0;
    // A credit note may be stored with negative amounts; EN 16931 states type 381 with positive ones.
    const sign = typeCode === "381" && grand < 0 ? -1 : 1;
    const money = (value: unknown): number | undefined => {
        const amount = measureAmount(value);
        return amount === undefined ? undefined : amount * sign;
    };
    const buyer = asRecord(document.buyer) ?? {};
    const terms = asRecord(document.paymentTerms) ?? {};
    const invoiceNumber = asString(record.invoiceNumber) ?? "";

    const lines: IInvoiceLine[] = records(document.lines)
        .sort((a, b) => (asNumber(a.positionNumber) ?? 0) - (asNumber(b.positionNumber) ?? 0))
        .map((position, index) => {
            const tax = asRecord(position.positionTax) ?? {};
            const vatCategory = category(tax.vatCategory);
            const quantity = (asNumber(position.quantity) ?? 0) * sign;
            const netAmount = money(position.lineNet) ?? 0;
            const priceBase = asNumber(position.priceBase) ?? 1;
            let unitCode = asString(position.unitCode);
            if (!unitCode) {
                try {
                    unitCode = uneceUnitCode(asString(position.unit) ?? "piece");
                } catch (error) {
                    findings.push({ rule: "HERP-UNIT", severity: "error", message: error instanceof Error ? error.message : String(error), path: `lines[${index}].unitCode` });
                    unitCode = "";
                }
            }
            // In gross mode the unit price includes VAT: the net price comes from the frozen line net.
            const netPrice = document.priceMode === "gross"
                ? netPriceFromLine(netAmount, quantity, priceBase)
                : asNumber(position.unitPrice) ?? 0;
            // A percent needs the amount it was taken from (PEPPOL-EN16931-R041): the line before the
            // discount. A percent that does not give the frozen amount is left out, the amount counts.
            const lineBase = round2(quantity * netPrice / priceBase);
            const allowances: ILineAllowanceCharge[] = records(position.lineDiscounts).map((discount) => {
                const amount = measureAmount(discount.lineDiscountAmount) ?? 0;
                const share = percent(asNumber(discount.lineDiscountPercent));
                const matches = share !== undefined && Math.abs(round2(lineBase * share / 100) - amount) <= 0.01;
                return {
                    amount,
                    baseAmount: matches ? lineBase : undefined,
                    percent: matches ? share : undefined,
                    reason: asString(discount.lineDiscountReason),
                };
            });
            const note = asString(position.deliveryNoteNumber);
            return {
                id: String(asNumber(position.positionNumber) ?? index + 1),
                note: note ? `Delivery note ${note}` : undefined,
                quantity,
                unitCode,
                netAmount,
                allowances: allowances.length > 0 ? allowances : undefined,
                price: { netPrice, baseQuantity: priceBase !== 1 ? priceBase : undefined },
                vatCategory,
                vatRate: rateOf(vatCategory, tax.vatRate, profile),
                item: {
                    name: asString(position.itemName) ?? asString(position.sku) ?? "-",
                    description: asString(position.itemDescription),
                    sellerId: asString(position.sku),
                    buyerId: asString(position.buyerItemId),
                },
            };
        });

    const documentCharges = records(document.charges).map((entry): [string, IAllowanceCharge] => {
        const vatCategory = category(entry.vatCategory);
        return [asString(entry.chargeKind) ?? "charge", {
            amount: money(entry.chargeAmount) ?? 0,
            baseAmount: money(entry.chargeBaseAmount),
            percent: percent(asNumber(entry.chargePercent)),
            vatCategory,
            vatRate: rateOf(vatCategory, entry.vatRate, profile),
            reason: asString(entry.chargeReason),
            reasonCode: asString(entry.chargeReasonCode),
        }];
    });
    const allowances = documentCharges.filter(([kind]) => kind === "allowance").map(([, entry]) => entry);
    const charges = documentCharges.filter(([kind]) => kind !== "allowance").map(([, entry]) => entry);

    const vatBreakdown: IVatBreakdown[] = records(document.taxBreakdown).map((entry) => {
        const vatCategory = category(entry.vatCategory);
        return {
            category: vatCategory,
            rate: rateOf(vatCategory, entry.vatRate, profile),
            taxableAmount: money(entry.breakdownTaxable) ?? 0,
            taxAmount: money(entry.breakdownTax) ?? 0,
            exemptionReason: asString(entry.exemptionReason),
            exemptionReasonCode: asString(entry.exemptionCode),
        };
    });

    const prepaid = money(totals.prepaidAmount);
    const grandTotal = money(totals.grossTotal) ?? 0;

    // The goods of an intra-community supply go to the buyer unless the invoice names another place (BR-IC-12).
    const deliveryParty = asRecord(document.deliveryParty);
    const needsCountry = vatBreakdown.some((entry) => entry.category === "K");
    const delivery: IDelivery = {
        partyName: asString(deliveryParty?.partyName),
        date: date(document.serviceDate),
        address: hasAddress(deliveryParty) ? address(deliveryParty) : needsCountry ? address(buyer) : undefined,
    };

    const meansCode = MEANS_CODES[asString(terms.paymentMeans) ?? "sepaCreditTransfer"] ?? "58";
    const iban = asString(seller.bankIban)?.replace(/\s+/g, "");
    const paymentInstructions: IPaymentInstructions = { meansCode, remittanceInformation: invoiceNumber || undefined };
    if ((meansCode === "58" || meansCode === "30") && iban) {
        paymentInstructions.creditTransfers = [{
            iban,
            accountName: asString(seller.bankAccountHolder) ?? asString(seller.partyName),
            bic: asString(seller.bankBic),
        }];
    }
    if (meansCode === "59") {
        paymentInstructions.directDebit = {
            mandateReference: asString(terms.mandateReference) ?? "",
            creditorId: asString(seller.sepaCreditorId) ?? "",
            debitedIban: asString(terms.debitedAccount)?.replace(/\s+/g, "") ?? "",
        };
    }

    const skonto = records(terms.paymentDiscounts)
        .map((entry) => ({ days: asNumber(entry.discountDays) ?? 0, percent: percent(asNumber(entry.discountPercent)) ?? 0 }))
        .filter((entry) => entry.percent > 0);
    const termsText = [asString(terms.paymentTermsText), skonto.length > 0 ? skontoText(skonto) : undefined]
        .filter((part): part is string => part !== undefined)
        .join("\n");

    const precedingInvoice = asRecord(document.precedingInvoice);
    const precedingNumber = asString(precedingInvoice?.precedingInvoiceNumber);
    const note = asString(document.invoiceNote);
    const sellerEmail = asString(seller.partyEmail);
    const electronicAddress = asString(seller.sellerElectronicAddress) ?? sellerEmail;
    const buyerEmail = asString(buyer.partyEmail);
    const registration = asString(seller.sellerRegistrationId);
    const customerNumber = asString(buyer.partyCustomerNumber);

    const invoice: IEInvoice = {
        number: invoiceNumber,
        issueDate: date(record.invoiceDate) ?? "",
        typeCode,
        currency: asString(document.currency) ?? measureUnit(totals.grossTotal) ?? "EUR",
        dueDate: date(document.dueDate),
        buyerReference: asString(buyer.partyBuyerReference),
        orderReference: asString(document.customerOrderNumber),
        despatchAdviceReference: asString(document.deliveryNoteNumbers)?.split(/[,;]/)[0]?.trim() || undefined,
        paymentTermsText: termsText || undefined,
        notes: note ? [{ text: note, subjectCode: "AAI" }] : undefined,
        precedingInvoices: precedingNumber ? [{ number: precedingNumber, issueDate: date(precedingInvoice?.precedingInvoiceDate) }] : undefined,
        seller: {
            name: asString(seller.partyName) ?? "",
            legalRegistrationId: registration ? { id: registration } : undefined,
            vatId: asString(seller.partyVatId),
            taxNumber: asString(seller.sellerTaxNumber),
            additionalLegalInfo: asString(seller.sellerLegalInfo),
            electronicAddress: electronicAddress ? { address: electronicAddress, schemeId: "EM" } : undefined,
            address: address(seller),
            contact: contact(seller.partyContactName, seller.partyPhone, sellerEmail),
        },
        buyer: {
            name: asString(buyer.partyName) ?? "",
            identifier: customerNumber ? { id: customerNumber } : undefined,
            vatId: asString(buyer.partyVatId),
            electronicAddress: buyerEmail ? { address: buyerEmail, schemeId: "EM" } : undefined,
            address: address(buyer),
            contact: contact(buyer.partyContactName, undefined, undefined),
        },
        delivery: delivery.date || delivery.address || delivery.partyName ? delivery : undefined,
        invoicingPeriod: date(document.servicePeriodStart) || date(document.servicePeriodEnd)
            ? { start: date(document.servicePeriodStart), end: date(document.servicePeriodEnd) }
            : undefined,
        paymentInstructions,
        allowances: allowances.length > 0 ? allowances : undefined,
        charges: charges.length > 0 ? charges : undefined,
        totals: {
            lineTotal: money(totals.lineTotal) ?? 0,
            allowanceTotal: money(totals.allowanceTotal),
            chargeTotal: money(totals.chargeTotal),
            taxBasisTotal: money(totals.netTotal) ?? 0,
            taxTotal: money(totals.taxTotal) ?? 0,
            grandTotal,
            prepaidAmount: prepaid,
            roundingAmount: money(totals.roundingAmount),
            duePayableAmount: money(totals.payableAmount) ?? grandTotal - (prepaid ?? 0),
        },
        vatBreakdown,
        lines,
    };
    return { invoice, findings };
}

function toCheck(finding: IEInvoiceFinding): IInvoiceCheck {
    return {
        checkRule: finding.rule,
        checkSeverity: finding.severity,
        checkMessage: finding.path ? `${finding.message} (${finding.path})` : finding.message,
    };
}

/**
 * The e-invoice of an invoice: checked, and when valid built as XML with its XMP and attachment. The
 * seller is the one the document froze when the invoice was issued.
 */
export function eInvoiceOf(record: Record<string, unknown>, setting: ProfileSetting): IEInvoiceResult {
    const document = documentOf(record);
    const profile = profileFor(setting, asString(asRecord(document.buyer)?.partyBuyerReference));
    const xmpOptions = facturXXmpOptions(profile);
    const empty = { profile, xml: "", filename: xmpOptions.documentFileName, xmp: buildFacturXXmp(xmpOptions), attachments: [] };
    if (!asRecord(document.seller)) {
        return { ...empty, valid: false, checks: [{ checkRule: "HERP-SELLER", checkSeverity: "error", checkMessage: "The tenant has no seller data: an administrator fills it in under Invoices > Seller" }] };
    }
    const { invoice, findings } = invoiceFromRecords(record, profile);
    const all = [...findings, ...checkInvoice(invoice, profile)];
    if (all.some((finding) => finding.severity === "error")) {
        return { ...empty, valid: false, checks: all.map(toCheck) };
    }
    try {
        const xml = buildCii(invoice, { profile });
        return { ...empty, valid: true, xml, attachments: [eInvoiceAttachment(profile, xml)], checks: all.map(toCheck) };
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ...empty, valid: false, checks: [...all.map(toCheck), { checkRule: "HERP-BUILD", checkSeverity: "error", checkMessage: message }] };
    }
}
