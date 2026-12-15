import { hasAtMostDecimals, isIsoDate, toCents } from "./format.js";
import type {
    EInvoiceProfile,
    IAllowanceCharge,
    IEInvoice,
    IEInvoiceFinding,
    IInvoiceLine,
    ILineAllowanceCharge,
    IPeriod,
    IPostalAddress,
    VatCategoryCode,
} from "./model.js";

/**
 * @file Checks an IEInvoice against the business rules of EN 16931 (BR-xx, BR-CO-xx, BR-DEC-xx and the
 * rules of the VAT categories S, Z, E, AE, K, G, O) and, for the profile xrechnung, against the rules of
 * the CIUS XRechnung 3.0.2 (BR-DE-xx and the Peppol rules XRechnung adopts). The rule ids and their
 * reading follow the official schematron files (CEN EN16931-CII 1.3.16 and XRechnung-CII 2.6.0 in the
 * KoSIT configuration 2026-08-31). Checks of this library start with "HERP-". The caller treats errors as
 * blocking and shows warnings.
 *
 * BR-CO-17 (VAT category tax amount = taxable amount x rate / 100, rounded to two decimals) has a
 * tolerance in the official schematron: the CII rule tests
 *   abs(BT-117) - 1 <= round(abs(BT-116) x BT-119 / 100 x 100) / 100 <= abs(BT-117) + 1
 * and BR-S-09 the same with "<", so a deviation of less than 1.00 (one currency unit, not one cent) passes
 * the validators. That matters for invoices from prices including VAT: the tax taken out of the gross sum
 * once (round2(G x r / (100 + r))) can differ by a cent from the net x rate. This checker reports a
 * deviation of 1.00 or more as an error (BR-CO-17) and any smaller deviation as a warning.
 */

type Severity = IEInvoiceFinding["severity"];

const TYPE_CODES = ["380", "381", "384", "386"];
const CATEGORIES: VatCategoryCode[] = ["S", "Z", "E", "AE", "K", "G", "O"];
/** The rule prefix of each VAT category in EN 16931. */
const CATEGORY_RULE: Record<VatCategoryCode, string> = { S: "BR-S", Z: "BR-Z", E: "BR-E", AE: "BR-AE", K: "BR-IC", G: "BR-G", O: "BR-O" };
const CATEGORY_NAME: Record<VatCategoryCode, string> = {
    S: "standard rated",
    Z: "zero rated",
    E: "exempt from VAT",
    AE: "reverse charge",
    K: "intra-community supply",
    G: "export outside the EU",
    O: "not subject to VAT",
};
/** ISO 3166-1 alpha-2 as in BR-CL-14 of the CEN schematron 1.3.16. */
const COUNTRY_CODES = new Set((
    "1A AD AE AF AG AI AL AM AN AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BL BJ BM BN BO BQ BR BS BT BV BW BY BZ " +
    "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA " +
    "GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE " +
    "KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU " +
    "MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA " +
    "SB SC SD SE SG SH SI SJ SK SL SM SN SO SR ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US " +
    "UY UZ VA VC VE VG VI VN VU WF WS XI YE YT ZA ZM ZW"
).split(" "));
const CREDIT_TRANSFER_CODES = ["30", "58"];
const CARD_CODES = ["48", "54", "55"];
const DIRECT_DEBIT_CODES = ["59"];
const XRECHNUNG_TYPE_CODES = ["326", "380", "384", "389", "381", "875", "876", "877"];
/** BR-DE-18, from XRechnung-CII 2.6.0 ($XR-SKONTO-REGEX), applied per line. */
const SKONTO_LINE = /^#SKONTO#TAGE=([0-9]+#PROZENT=[0-9]+\.[0-9]{2})(#BASISBETRAG=-?[0-9]+\.[0-9]{2})?#$/;
const XR_EMAIL = /^[^@\s]+@([^@.\s]+\.)+[^@.\s]+$/;
/** PEPPOL-EN16931-R040 / R120 compare with this slack. */
const SLACK_CENTS = 2;

function blank(value: string | undefined): boolean {
    return value === undefined || value.trim() === "";
}

function finite(value: number | undefined): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function sumCents(values: number[]): number {
    return values.reduce((sum, value) => sum + toCents(value), 0);
}

function formatCents(cents: number): string {
    return (cents / 100).toFixed(2);
}

function rateKey(rate: number | undefined): string {
    return rate === undefined ? "none" : String(Math.round(rate * 100));
}

function validIban(value: string): boolean {
    const iban = value.replace(/\s+/g, "").toUpperCase();
    if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) {
        return false;
    }
    const digits = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
    let remainder = 0;
    for (const digit of digits) {
        remainder = (remainder * 10 + Number(digit)) % 97;
    }
    return remainder === 1;
}

/** Collects the findings of one run. */
class Findings {
    readonly list: IEInvoiceFinding[] = [];

    constructor(readonly profile: EInvoiceProfile) {}

    get xrechnung(): boolean {
        return this.profile === "xrechnung";
    }

    add(severity: Severity, rule: string, message: string, path?: string): void {
        this.list.push(path === undefined ? { rule, severity, message } : { rule, severity, message, path });
    }

    error(rule: string, message: string, path?: string): void {
        this.add("error", rule, message, path);
    }

    warning(rule: string, message: string, path?: string): void {
        this.add("warning", rule, message, path);
    }

    /** An error in XRechnung (where the rule is fatal), a warning in EN 16931. */
    xrechnungError(rule: string, message: string, path?: string): void {
        this.add(this.xrechnung ? "error" : "warning", rule, message, path);
    }
}

/** A line, allowance or charge that carries a VAT category, with the sign it adds to the taxable amount. */
interface ITaxedEntry {
    source: "line" | "allowance" | "charge";
    category: VatCategoryCode;
    rate: number | undefined;
    amount: number;
    path: string;
}

function taxedEntries(invoice: IEInvoice): ITaxedEntry[] {
    return [
        ...invoice.lines.map((line, index): ITaxedEntry => ({ source: "line", category: line.vatCategory, rate: line.vatRate, amount: line.netAmount, path: `lines[${index}]` })),
        ...(invoice.allowances ?? []).map((entry, index): ITaxedEntry => ({ source: "allowance", category: entry.vatCategory, rate: entry.vatRate, amount: -entry.amount, path: `allowances[${index}]` })),
        ...(invoice.charges ?? []).map((entry, index): ITaxedEntry => ({ source: "charge", category: entry.vatCategory, rate: entry.vatRate, amount: entry.amount, path: `charges[${index}]` })),
    ];
}

// ---- header, dates and parties -----------------------------------------------------------------------

function checkDate(findings: Findings, value: string | undefined, path: string): void {
    if (value !== undefined && !isIsoDate(value)) {
        findings.error("HERP-DATE", `The date "${value}" is not an ISO calendar date (YYYY-MM-DD).`, path);
    }
}

function checkPeriod(findings: Findings, period: IPeriod | undefined, path: string, emptyRule: string, orderRule: string): void {
    if (!period) {
        return;
    }
    checkDate(findings, period.start, `${path}.start`);
    checkDate(findings, period.end, `${path}.end`);
    if (blank(period.start) && blank(period.end)) {
        findings.error(emptyRule, "A period needs a start date, an end date or both.", path);
    } else if (isIsoDate(period.start) && isIsoDate(period.end) && (period.end ?? "") < (period.start ?? "")) {
        findings.error(orderRule, "The end date of the period is before its start date.", `${path}.end`);
    }
}

function checkHeader(findings: Findings, invoice: IEInvoice): void {
    if (blank(invoice.number)) {
        findings.error("BR-02", "The invoice needs an invoice number (BT-1).", "number");
    }
    if (blank(invoice.issueDate)) {
        findings.error("BR-03", "The invoice needs an issue date (BT-2).", "issueDate");
    } else {
        checkDate(findings, invoice.issueDate, "issueDate");
    }
    if (!TYPE_CODES.includes(invoice.typeCode)) {
        findings.error("BR-04", `The invoice type code (BT-3) must be one of ${TYPE_CODES.join(", ")}.`, "typeCode");
    }
    if (blank(invoice.currency)) {
        findings.error("BR-05", "The invoice needs a currency code (BT-5).", "currency");
    } else if (!/^[A-Z]{3}$/.test(invoice.currency)) {
        findings.error("BR-CL-04", `The currency "${invoice.currency}" is not an ISO 4217 code.`, "currency");
    }
    if (invoice.taxCurrency !== undefined) {
        if (!/^[A-Z]{3}$/.test(invoice.taxCurrency)) {
            findings.error("BR-CL-05", `The VAT accounting currency "${invoice.taxCurrency}" is not an ISO 4217 code.`, "taxCurrency");
        }
        if (!finite(invoice.totals.taxTotalInTaxCurrency)) {
            findings.error("BR-53", "With a VAT accounting currency (BT-6) the VAT total in that currency (BT-111) is needed.", "totals.taxTotalInTaxCurrency");
        }
        if (findings.xrechnung && invoice.taxCurrency === invoice.currency) {
            findings.error("PEPPOL-EN16931-R005", "The VAT accounting currency (BT-6) must differ from the invoice currency.", "taxCurrency");
        }
    }
    checkDate(findings, invoice.dueDate, "dueDate");
    checkDate(findings, invoice.delivery?.date, "delivery.date");
    checkPeriod(findings, invoice.invoicingPeriod, "invoicingPeriod", "BR-CO-19", "BR-29");
    (invoice.precedingInvoices ?? []).forEach((preceding, index) => {
        if (blank(preceding.number)) {
            findings.error("BR-55", "Each preceding invoice reference needs the number of that invoice (BT-25).", `precedingInvoices[${index}].number`);
        }
        checkDate(findings, preceding.issueDate, `precedingInvoices[${index}].issueDate`);
    });
}

function checkCountry(findings: Findings, value: string | undefined, path: string, missingRule: string, what: string): void {
    if (blank(value)) {
        findings.error(missingRule, `The ${what} needs a country code.`, path);
    } else if (!COUNTRY_CODES.has(value ?? "")) {
        findings.error("BR-CL-14", `"${value ?? ""}" is not an ISO 3166-1 alpha-2 country code.`, path);
    }
}

function checkVatId(findings: Findings, value: string | undefined, path: string): void {
    if (blank(value)) {
        return;
    }
    const prefix = (value ?? "").trim().slice(0, 2);
    if (prefix !== "EL" && !COUNTRY_CODES.has(prefix)) {
        findings.error("BR-CO-09", `The VAT id "${value ?? ""}" needs a country prefix (ISO 3166-1 alpha-2, EL for Greece).`, path);
    }
}

function checkAddress(findings: Findings, address: IPostalAddress | undefined, path: string, missingRule: string, countryRule: string, what: string): void {
    if (!address) {
        findings.error(missingRule, `The ${what} needs a postal address.`, path);
        return;
    }
    checkCountry(findings, address.countryCode, `${path}.countryCode`, countryRule, what);
}

function checkParties(findings: Findings, invoice: IEInvoice): void {
    const { seller, buyer } = invoice;
    if (blank(seller.name)) {
        findings.error("BR-06", "The invoice needs the seller name (BT-27).", "seller.name");
    }
    checkAddress(findings, seller.address, "seller.address", "BR-08", "BR-09", "seller");
    const sellerIdentified = (seller.identifiers ?? []).some((identifier) => !blank(identifier.id)) || !blank(seller.legalRegistrationId?.id) || !blank(seller.vatId);
    if (!sellerIdentified) {
        findings.error("BR-CO-26", "The seller needs an identifier (BT-29), a legal registration id (BT-30) or a VAT id (BT-31).", "seller");
    }
    if (seller.electronicAddress && blank(seller.electronicAddress.schemeId)) {
        findings.error("BR-62", "The seller electronic address (BT-34) needs a scheme.", "seller.electronicAddress.schemeId");
    }
    checkVatId(findings, seller.vatId, "seller.vatId");

    if (blank(buyer.name)) {
        findings.error("BR-07", "The invoice needs the buyer name (BT-44).", "buyer.name");
    }
    checkAddress(findings, buyer.address, "buyer.address", "BR-10", "BR-11", "buyer");
    if (buyer.electronicAddress && blank(buyer.electronicAddress.schemeId)) {
        findings.error("BR-63", "The buyer electronic address (BT-49) needs a scheme.", "buyer.electronicAddress.schemeId");
    }
    checkVatId(findings, buyer.vatId, "buyer.vatId");

    if (invoice.delivery?.address) {
        checkCountry(findings, invoice.delivery.address.countryCode, "delivery.address.countryCode", "BR-57", "deliver-to address");
    }
}

// ---- lines, allowances and charges -------------------------------------------------------------------

function checkAllowanceChargeAmounts(
    findings: Findings,
    entry: IAllowanceCharge | ILineAllowanceCharge,
    path: string,
    rules: { amount: string; reason: string; amountDecimals: string; baseDecimals: string },
    what: string,
): void {
    if (!finite(entry.amount)) {
        findings.error(rules.amount, `The ${what} needs an amount.`, `${path}.amount`);
    } else if (!hasAtMostDecimals(entry.amount, 2)) {
        findings.error(rules.amountDecimals, `The ${what} amount may have at most two decimals.`, `${path}.amount`);
    }
    if (entry.baseAmount !== undefined && !hasAtMostDecimals(entry.baseAmount, 2)) {
        findings.error(rules.baseDecimals, `The ${what} base amount may have at most two decimals.`, `${path}.baseAmount`);
    }
    if (blank(entry.reason) && blank(entry.reasonCode)) {
        findings.error(rules.reason, `The ${what} needs a reason or a reason code.`, path);
    }
    const hasPercent = entry.percent !== undefined;
    const hasBase = entry.baseAmount !== undefined;
    if (findings.xrechnung && hasPercent && !hasBase) {
        findings.error("PEPPOL-EN16931-R041", `The ${what} needs a base amount when it has a percentage.`, `${path}.baseAmount`);
    }
    if (findings.xrechnung && hasBase && !hasPercent) {
        findings.error("PEPPOL-EN16931-R042", `The ${what} needs a percentage when it has a base amount.`, `${path}.percent`);
    }
    if (finite(entry.amount) && finite(entry.baseAmount) && finite(entry.percent)) {
        const expected = (entry.baseAmount * entry.percent) / 100;
        if (Math.abs(toCents(expected) - toCents(entry.amount)) > SLACK_CENTS) {
            findings.xrechnungError("PEPPOL-EN16931-R040", `The ${what} amount ${entry.amount.toFixed(2)} is not base x percentage / 100 (${expected.toFixed(2)}).`, `${path}.amount`);
        }
    }
}

function checkLine(findings: Findings, line: IInvoiceLine, index: number, seenIds: Set<string>): void {
    const path = `lines[${index}]`;
    if (blank(line.id)) {
        findings.error("BR-21", "Each line needs a line id (BT-126).", `${path}.id`);
    } else if (seenIds.has(line.id)) {
        findings.error("HERP-LINE-ID", `The line id "${line.id}" is used more than once.`, `${path}.id`);
    } else {
        seenIds.add(line.id);
    }
    if (!finite(line.quantity)) {
        findings.error("BR-22", "Each line needs an invoiced quantity (BT-129).", `${path}.quantity`);
    }
    if (blank(line.unitCode)) {
        findings.error("BR-23", "Each line needs a unit of measure code (BT-130).", `${path}.unitCode`);
    } else if (!/^[A-Z0-9]{2,3}$/.test(line.unitCode)) {
        findings.error("BR-CL-23", `"${line.unitCode}" is not a UN/ECE Rec 20/21 unit code.`, `${path}.unitCode`);
    }
    if (!finite(line.netAmount)) {
        findings.error("BR-24", "Each line needs a line net amount (BT-131).", `${path}.netAmount`);
    } else if (!hasAtMostDecimals(line.netAmount, 2)) {
        findings.error("BR-DEC-23", "The line net amount may have at most two decimals.", `${path}.netAmount`);
    }
    if (blank(line.item?.name)) {
        findings.error("BR-25", "Each line needs an item name (BT-153).", `${path}.item.name`);
    }
    const { price } = line;
    if (!finite(price?.netPrice)) {
        findings.error("BR-26", "Each line needs an item net price (BT-146).", `${path}.price.netPrice`);
    } else if (price.netPrice < 0) {
        findings.error("BR-27", "The item net price must not be negative.", `${path}.price.netPrice`);
    }
    if (price?.grossPrice !== undefined && price.grossPrice < 0) {
        findings.error("BR-28", "The item gross price must not be negative.", `${path}.price.grossPrice`);
    }
    if (price?.baseQuantity !== undefined && !(price.baseQuantity > 0)) {
        findings.error("PEPPOL-EN16931-R121", "The price base quantity must be above zero.", `${path}.price.baseQuantity`);
    }
    if (finite(price?.grossPrice) && finite(price?.netPrice)) {
        const expectedNet = price.grossPrice - (price.discount ?? 0);
        if (Math.abs(expectedNet - price.netPrice) > 1e-9) {
            findings.xrechnungError("PEPPOL-EN16931-R046", `The net price ${String(price.netPrice)} must equal gross price ${String(price.grossPrice)} minus the price discount.`, `${path}.price.netPrice`);
        }
    }
    if (!CATEGORIES.includes(line.vatCategory)) {
        findings.error("BR-CO-04", "Each line needs a VAT category code (BT-151).", `${path}.vatCategory`);
    }
    (line.allowances ?? []).forEach((allowance, allowanceIndex) => checkAllowanceChargeAmounts(
        findings, allowance, `${path}.allowances[${allowanceIndex}]`,
        { amount: "BR-41", reason: "BR-42", amountDecimals: "BR-DEC-24", baseDecimals: "BR-DEC-25" }, "line allowance",
    ));
    (line.charges ?? []).forEach((charge, chargeIndex) => checkAllowanceChargeAmounts(
        findings, charge, `${path}.charges[${chargeIndex}]`,
        { amount: "BR-43", reason: "BR-44", amountDecimals: "BR-DEC-27", baseDecimals: "BR-DEC-28" }, "line charge",
    ));
    checkPeriod(findings, line.period, `${path}.period`, "BR-CO-20", "BR-30");
    (line.item?.attributes ?? []).forEach((attribute, attributeIndex) => {
        if (blank(attribute.name) || blank(attribute.value)) {
            findings.error("BR-54", "Each item attribute needs a name and a value.", `${path}.item.attributes[${attributeIndex}]`);
        }
    });
    if (line.item?.standardId && blank(line.item.standardId.schemeId)) {
        findings.error("BR-64", "The item standard identifier (BT-157) needs a scheme.", `${path}.item.standardId.schemeId`);
    }

    // PEPPOL-EN16931-R120 (a warning in XRechnung): quantity x net price / base quantity + charges - allowances.
    const baseQuantity = price?.baseQuantity ?? 1;
    if (finite(line.quantity) && finite(price?.netPrice) && finite(line.netAmount) && baseQuantity > 0) {
        const expected = (line.quantity * price.netPrice) / baseQuantity
            + (line.charges ?? []).reduce((sum, charge) => sum + (finite(charge.amount) ? charge.amount : 0), 0)
            - (line.allowances ?? []).reduce((sum, allowance) => sum + (finite(allowance.amount) ? allowance.amount : 0), 0);
        if (Math.abs(toCents(expected) - toCents(line.netAmount)) > SLACK_CENTS) {
            findings.warning("HERP-LINE-NET", `The line net amount ${line.netAmount.toFixed(2)} does not follow from quantity, price and line allowances/charges (${expected.toFixed(2)}, PEPPOL-EN16931-R120).`, `${path}.netAmount`);
        }
    }
}

function checkLines(findings: Findings, invoice: IEInvoice): void {
    if (invoice.lines.length === 0) {
        findings.error("BR-16", "The invoice needs at least one line.", "lines");
    }
    const seenIds = new Set<string>();
    invoice.lines.forEach((line, index) => checkLine(findings, line, index, seenIds));
}

function checkDocumentAllowancesAndCharges(findings: Findings, invoice: IEInvoice): void {
    (invoice.allowances ?? []).forEach((entry, index) => {
        if (!CATEGORIES.includes(entry.vatCategory)) {
            findings.error("BR-32", "Each document allowance needs a VAT category code (BT-95).", `allowances[${index}].vatCategory`);
        }
        checkAllowanceChargeAmounts(findings, entry, `allowances[${index}]`, { amount: "BR-31", reason: "BR-33", amountDecimals: "BR-DEC-01", baseDecimals: "BR-DEC-02" }, "document allowance");
    });
    (invoice.charges ?? []).forEach((entry, index) => {
        if (!CATEGORIES.includes(entry.vatCategory)) {
            findings.error("BR-37", "Each document charge needs a VAT category code (BT-102).", `charges[${index}].vatCategory`);
        }
        checkAllowanceChargeAmounts(findings, entry, `charges[${index}]`, { amount: "BR-36", reason: "BR-38", amountDecimals: "BR-DEC-05", baseDecimals: "BR-DEC-06" }, "document charge");
    });
}

// ---- totals ------------------------------------------------------------------------------------------

function checkTotals(findings: Findings, invoice: IEInvoice): void {
    const { totals } = invoice;
    const required: Array<[keyof typeof totals, string, string]> = [
        ["lineTotal", "BR-12", "the sum of line net amounts (BT-106)"],
        ["taxBasisTotal", "BR-13", "the total without VAT (BT-109)"],
        ["grandTotal", "BR-14", "the total with VAT (BT-112)"],
        ["duePayableAmount", "BR-15", "the amount due (BT-115)"],
    ];
    for (const [key, rule, what] of required) {
        if (!finite(totals[key])) {
            findings.error(rule, `The invoice needs ${what}.`, `totals.${key}`);
        }
    }
    const decimals: Array<[keyof typeof totals, string]> = [
        ["lineTotal", "BR-DEC-09"], ["allowanceTotal", "BR-DEC-10"], ["chargeTotal", "BR-DEC-11"], ["taxBasisTotal", "BR-DEC-12"],
        ["taxTotal", "BR-DEC-13"], ["taxTotalInTaxCurrency", "BR-DEC-15"], ["grandTotal", "BR-DEC-14"], ["prepaidAmount", "BR-DEC-16"],
        ["roundingAmount", "BR-DEC-17"], ["duePayableAmount", "BR-DEC-18"],
    ];
    for (const [key, rule] of decimals) {
        const value = totals[key];
        if (finite(value) && !hasAtMostDecimals(value, 2)) {
            findings.error(rule, `The total ${String(key)} may have at most two decimals.`, `totals.${String(key)}`);
        }
    }
    if (!finite(totals.taxTotal)) {
        findings.error("BR-CO-14", "The invoice needs the VAT total (BT-110).", "totals.taxTotal");
    }
    if (![totals.lineTotal, totals.taxBasisTotal, totals.taxTotal, totals.grandTotal, totals.duePayableAmount].every(finite)) {
        return;
    }

    const lineSum = sumCents(invoice.lines.map((line) => (finite(line.netAmount) ? line.netAmount : 0)));
    if (toCents(totals.lineTotal) !== lineSum) {
        findings.error("BR-CO-10", `The sum of line net amounts is ${formatCents(lineSum)}, BT-106 says ${totals.lineTotal.toFixed(2)}.`, "totals.lineTotal");
    }
    const allowances = invoice.allowances ?? [];
    const allowanceSum = sumCents(allowances.map((entry) => (finite(entry.amount) ? entry.amount : 0)));
    if (allowances.length > 0 ? !finite(totals.allowanceTotal) || toCents(totals.allowanceTotal) !== allowanceSum : finite(totals.allowanceTotal) && toCents(totals.allowanceTotal) !== 0) {
        findings.error("BR-CO-11", `The sum of document allowances is ${formatCents(allowanceSum)}, BT-107 says ${totals.allowanceTotal === undefined ? "nothing" : totals.allowanceTotal.toFixed(2)}.`, "totals.allowanceTotal");
    }
    const charges = invoice.charges ?? [];
    const chargeSum = sumCents(charges.map((entry) => (finite(entry.amount) ? entry.amount : 0)));
    if (charges.length > 0 ? !finite(totals.chargeTotal) || toCents(totals.chargeTotal) !== chargeSum : finite(totals.chargeTotal) && toCents(totals.chargeTotal) !== 0) {
        findings.error("BR-CO-12", `The sum of document charges is ${formatCents(chargeSum)}, BT-108 says ${totals.chargeTotal === undefined ? "nothing" : totals.chargeTotal.toFixed(2)}.`, "totals.chargeTotal");
    }
    const taxBasis = toCents(totals.lineTotal) - toCents(totals.allowanceTotal ?? 0) + toCents(totals.chargeTotal ?? 0);
    if (toCents(totals.taxBasisTotal) !== taxBasis) {
        findings.error("BR-CO-13", `The total without VAT must be BT-106 - BT-107 + BT-108 = ${formatCents(taxBasis)}, BT-109 says ${totals.taxBasisTotal.toFixed(2)}.`, "totals.taxBasisTotal");
    }
    const taxSum = sumCents(invoice.vatBreakdown.map((entry) => (finite(entry.taxAmount) ? entry.taxAmount : 0)));
    if (toCents(totals.taxTotal) !== taxSum) {
        findings.error("BR-CO-14", `The VAT total must be the sum of the VAT breakdown (${formatCents(taxSum)}), BT-110 says ${totals.taxTotal.toFixed(2)}.`, "totals.taxTotal");
    }
    const taxableSum = sumCents(invoice.vatBreakdown.map((entry) => (finite(entry.taxableAmount) ? entry.taxableAmount : 0)));
    if (invoice.vatBreakdown.length > 0 && toCents(totals.taxBasisTotal) !== taxableSum) {
        findings.error("HERP-TAX-BASIS", `The taxable amounts of the VAT breakdown add up to ${formatCents(taxableSum)}, the total without VAT (BT-109) is ${totals.taxBasisTotal.toFixed(2)}.`, "vatBreakdown");
    }
    const grand = toCents(totals.taxBasisTotal) + toCents(totals.taxTotal);
    if (toCents(totals.grandTotal) !== grand) {
        findings.error("BR-CO-15", `The total with VAT must be BT-109 + BT-110 = ${formatCents(grand)}, BT-112 says ${totals.grandTotal.toFixed(2)}.`, "totals.grandTotal");
    }
    const due = toCents(totals.grandTotal) - toCents(totals.prepaidAmount ?? 0) + toCents(totals.roundingAmount ?? 0);
    if (toCents(totals.duePayableAmount) !== due) {
        findings.error("BR-CO-16", `The amount due must be BT-112 - BT-113 + BT-114 = ${formatCents(due)}, BT-115 says ${totals.duePayableAmount.toFixed(2)}.`, "totals.duePayableAmount");
    }
    if (totals.duePayableAmount > 0 && blank(invoice.dueDate) && blank(invoice.paymentTermsText)) {
        findings.error("BR-CO-25", "An invoice with an amount due needs a due date (BT-9) or payment terms (BT-20).", "dueDate");
    }
}

// ---- VAT breakdown and VAT categories ----------------------------------------------------------------

/** Expected tax in cents: round(|taxable| x rate / 100), half up, in exact integer arithmetic. */
function expectedTaxCents(taxable: number, rate: number): number {
    const product = Math.abs(toCents(taxable)) * Math.round(rate * 100);
    const quotient = Math.floor(product / 10000);
    return product - quotient * 10000 >= 5000 ? quotient + 1 : quotient;
}

function checkRateOfEntry(findings: Findings, entry: ITaxedEntry): void {
    const rules = { line: "05", allowance: "06", charge: "07" };
    const rule = `${CATEGORY_RULE[entry.category]}-${rules[entry.source]}`;
    const what = `${entry.source === "line" ? "A line" : `A document ${entry.source}`} in category ${entry.category} (${CATEGORY_NAME[entry.category]})`;
    if (entry.category === "S") {
        if (!(finite(entry.rate) && entry.rate > 0)) {
            findings.error(rule, `${what} needs a VAT rate above zero.`, `${entry.path}.vatRate`);
        }
    } else if (entry.category === "O") {
        if (entry.rate !== undefined) {
            findings.error(rule, `${what} must not have a VAT rate.`, `${entry.path}.vatRate`);
        }
    } else if (entry.rate !== 0) {
        findings.error(rule, `${what} needs the VAT rate 0.`, `${entry.path}.vatRate`);
    }
}

function checkPartiesOfCategory(findings: Findings, invoice: IEInvoice, category: VatCategoryCode, source: ITaxedEntry["source"]): void {
    const rule = `${CATEGORY_RULE[category]}-${{ line: "02", allowance: "03", charge: "04" }[source]}`;
    const sellerVat = !blank(invoice.seller.vatId);
    const sellerTax = sellerVat || !blank(invoice.seller.taxNumber);
    const buyerVat = !blank(invoice.buyer.vatId);
    const what = `An invoice with ${source === "line" ? "lines" : `document ${source}s`} in category ${category} (${CATEGORY_NAME[category]})`;
    switch (category) {
        case "S":
        case "Z":
        case "E":
            if (!sellerTax) {
                findings.error(rule, `${what} needs the seller VAT id (BT-31) or tax number (BT-32).`, "seller.vatId");
            }
            break;
        case "AE":
            if (!sellerTax || !(buyerVat || !blank(invoice.buyer.legalRegistrationId?.id))) {
                findings.error(rule, `${what} needs the seller VAT id or tax number and the buyer VAT id (BT-48) or legal registration id (BT-47).`, sellerTax ? "buyer.vatId" : "seller.vatId");
            }
            break;
        case "K":
            if (!sellerVat || !buyerVat) {
                findings.error(rule, `${what} needs the VAT ids of seller (BT-31) and buyer (BT-48).`, sellerVat ? "buyer.vatId" : "seller.vatId");
            }
            break;
        case "G":
            if (!sellerVat) {
                findings.error(rule, `${what} needs the seller VAT id (BT-31).`, "seller.vatId");
            }
            break;
        case "O":
            if (sellerVat || buyerVat) {
                findings.error(rule, `${what} must not carry the VAT id of seller or buyer.`, sellerVat ? "seller.vatId" : "buyer.vatId");
            }
            break;
    }
}

function checkVatBreakdown(findings: Findings, invoice: IEInvoice): void {
    const breakdown = invoice.vatBreakdown;
    if (breakdown.length === 0) {
        findings.error("BR-CO-18", "The invoice needs at least one VAT breakdown (BG-23).", "vatBreakdown");
    }
    breakdown.forEach((entry, index) => {
        const path = `vatBreakdown[${index}]`;
        if (!finite(entry.taxableAmount)) {
            findings.error("BR-45", "Each VAT breakdown needs a taxable amount (BT-116).", `${path}.taxableAmount`);
        } else if (!hasAtMostDecimals(entry.taxableAmount, 2)) {
            findings.error("BR-DEC-19", "The taxable amount may have at most two decimals.", `${path}.taxableAmount`);
        }
        if (!finite(entry.taxAmount)) {
            findings.error("BR-46", "Each VAT breakdown needs a tax amount (BT-117).", `${path}.taxAmount`);
        } else if (!hasAtMostDecimals(entry.taxAmount, 2)) {
            findings.error("BR-DEC-20", "The tax amount may have at most two decimals.", `${path}.taxAmount`);
        }
        if (!CATEGORIES.includes(entry.category)) {
            findings.error("BR-47", "Each VAT breakdown needs a VAT category code (BT-118).", `${path}.category`);
            return;
        }
        if (entry.rate === undefined && entry.category !== "O") {
            findings.error("BR-48", "Each VAT breakdown needs a VAT rate (BT-119), except category O.", `${path}.rate`);
        }
        if (findings.xrechnung && entry.rate === undefined) {
            findings.error("BR-DE-14", "XRechnung needs a VAT rate (BT-119) in every VAT breakdown, 0 for category O.", `${path}.rate`);
        }
        const prefix = CATEGORY_RULE[entry.category];
        const hasExemption = !blank(entry.exemptionReason) || !blank(entry.exemptionReasonCode);
        if ((entry.category === "S" || entry.category === "Z") && hasExemption) {
            findings.error(`${prefix}-10`, `A VAT breakdown in category ${entry.category} must not have an exemption reason (BT-120/BT-121).`, `${path}.exemptionReason`);
        }
        if (entry.category !== "S" && entry.category !== "Z" && !hasExemption) {
            findings.error(`${prefix}-10`, `A VAT breakdown in category ${entry.category} (${CATEGORY_NAME[entry.category]}) needs an exemption reason text (BT-120) or code (BT-121).`, `${path}.exemptionReason`);
        }
        if (entry.category !== "S" && finite(entry.taxAmount) && toCents(entry.taxAmount) !== 0) {
            findings.error(`${prefix}-09`, `The tax amount of a VAT breakdown in category ${entry.category} must be 0.`, `${path}.taxAmount`);
        }
        // BR-CO-17 with the tolerance of the official schematron, see the file comment.
        if (finite(entry.rate) && entry.rate !== 0 && finite(entry.taxableAmount) && finite(entry.taxAmount)) {
            const expected = expectedTaxCents(entry.taxableAmount, entry.rate);
            const deviation = Math.abs(toCents(entry.taxAmount)) - expected;
            if (Math.abs(deviation) >= 100) {
                findings.error("BR-CO-17", `The tax amount ${entry.taxAmount.toFixed(2)} is not taxable amount x rate (${formatCents(expected)}); the official rules tolerate less than 1.00.`, `${path}.taxAmount`);
            } else if (deviation !== 0) {
                findings.warning("BR-CO-17", `The tax amount ${entry.taxAmount.toFixed(2)} differs by ${formatCents(Math.abs(deviation))} from taxable amount x rate (${formatCents(expected)}). The official rules accept a deviation below 1.00 (usual for prices including VAT).`, `${path}.taxAmount`);
            }
        }
    });

    const entries = taxedEntries(invoice);
    for (const entry of entries) {
        if (CATEGORIES.includes(entry.category)) {
            checkRateOfEntry(findings, entry);
        }
    }
    for (const category of CATEGORIES) {
        for (const source of ["line", "allowance", "charge"] as const) {
            if (entries.some((entry) => entry.category === category && entry.source === source)) {
                checkPartiesOfCategory(findings, invoice, category, source);
            }
        }
    }
    checkCategoryGroups(findings, invoice, entries);
}

/** BR-x-01 (a breakdown for each category in use) and BR-x-08 (its taxable amount is the sum of its entries). */
function checkCategoryGroups(findings: Findings, invoice: IEInvoice, entries: ITaxedEntry[]): void {
    const breakdown = invoice.vatBreakdown;
    const sumOf = (matches: (entry: ITaxedEntry) => boolean): number => sumCents(entries.filter(matches).map((entry) => (finite(entry.amount) ? entry.amount : 0)));

    // S: one breakdown per rate.
    const sRates = new Set(entries.filter((entry) => entry.category === "S").map((entry) => rateKey(entry.rate)));
    const sBreakdowns = breakdown.filter((entry) => entry.category === "S");
    if (sRates.size > 0 && sBreakdowns.length === 0) {
        findings.error("BR-S-01", "Lines, allowances or charges in category S need a VAT breakdown in category S.", "vatBreakdown");
    } else {
        for (const key of sRates) {
            if (key !== "none" && !sBreakdowns.some((entry) => rateKey(entry.rate) === key)) {
                findings.error("BR-S-08", `There is no VAT breakdown for category S at ${String(Number(key) / 100)} %.`, "vatBreakdown");
            }
        }
    }
    breakdown.forEach((entry, index) => {
        if (entry.category !== "S" || !finite(entry.taxableAmount)) {
            return;
        }
        const key = rateKey(entry.rate);
        if (breakdown.findIndex((other) => other.category === "S" && rateKey(other.rate) === key) !== index) {
            findings.error("BR-S-08", `There is more than one VAT breakdown for category S at ${String(entry.rate)} %.`, `vatBreakdown[${index}]`);
            return;
        }
        const expected = sumOf((item) => item.category === "S" && rateKey(item.rate) === key);
        if (toCents(entry.taxableAmount) !== expected) {
            findings.error("BR-S-08", `The taxable amount of category S at ${String(entry.rate)} % must be the sum of its lines and charges minus its allowances (${formatCents(expected)}).`, `vatBreakdown[${index}].taxableAmount`);
        }
    });

    // The other categories: exactly one breakdown each.
    for (const category of CATEGORIES.filter((code) => code !== "S")) {
        const prefix = CATEGORY_RULE[category];
        const used = entries.some((entry) => entry.category === category);
        const groups = breakdown.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.category === category);
        if ((used && groups.length !== 1) || groups.length > 1) {
            findings.error(`${prefix}-01`, `An invoice with category ${category} (${CATEGORY_NAME[category]}) needs exactly one VAT breakdown in that category, it has ${String(groups.length)}.`, "vatBreakdown");
        }
        if (groups.length === 1 && finite(groups[0].entry.taxableAmount)) {
            const expected = sumOf((item) => item.category === category);
            if (toCents(groups[0].entry.taxableAmount) !== expected) {
                findings.error(`${prefix}-08`, `The taxable amount of category ${category} must be the sum of its lines and charges minus its allowances (${formatCents(expected)}).`, `vatBreakdown[${groups[0].index}].taxableAmount`);
            }
        }
    }

    if (breakdown.some((entry) => entry.category === "K")) {
        const hasPeriod = !blank(invoice.invoicingPeriod?.start) || !blank(invoice.invoicingPeriod?.end);
        if (blank(invoice.delivery?.date) && !hasPeriod) {
            findings.error("BR-IC-11", "An intra-community supply needs the actual delivery date (BT-72) or the invoicing period (BG-14).", "delivery.date");
        }
        if (blank(invoice.delivery?.address?.countryCode)) {
            findings.error("BR-IC-12", "An intra-community supply needs the deliver-to country (BT-80).", "delivery.address.countryCode");
        }
    }
    if (breakdown.some((entry) => entry.category === "O")) {
        if (breakdown.some((entry) => entry.category !== "O")) {
            findings.error("BR-O-11", "An invoice with category O (not subject to VAT) must not have other VAT breakdowns.", "vatBreakdown");
        }
        if (entries.some((entry) => entry.source === "line" && entry.category !== "O")) {
            findings.error("BR-O-12", "An invoice with category O must not have lines in other categories.", "lines");
        }
        if (entries.some((entry) => entry.source === "allowance" && entry.category !== "O")) {
            findings.error("BR-O-13", "An invoice with category O must not have document allowances in other categories.", "allowances");
        }
        if (entries.some((entry) => entry.source === "charge" && entry.category !== "O")) {
            findings.error("BR-O-14", "An invoice with category O must not have document charges in other categories.", "charges");
        }
    }
}

// ---- payment, periods, Skonto ------------------------------------------------------------------------

function checkPayment(findings: Findings, invoice: IEInvoice): void {
    const payment = invoice.paymentInstructions;
    if (!payment) {
        return;
    }
    const code = payment.meansCode?.trim() ?? "";
    if (code === "") {
        findings.error("BR-49", "The payment instructions need a payment means code (BT-81).", "paymentInstructions.meansCode");
    } else if (!/^([0-9]{1,3}|ZZZ)$/.test(code)) {
        findings.error("BR-CL-16", `"${code}" is not a payment means code of UNTDID 4461.`, "paymentInstructions.meansCode");
    }
    const transfers = payment.creditTransfers ?? [];
    transfers.forEach((transfer, index) => {
        if (blank(transfer.iban)) {
            findings.error("BR-50", "A credit transfer needs the payment account (BT-84).", `paymentInstructions.creditTransfers[${index}].iban`);
        }
    });
    const isTransfer = CREDIT_TRANSFER_CODES.includes(code);
    const isCard = CARD_CODES.includes(code);
    const isDebit = DIRECT_DEBIT_CODES.includes(code);
    if (isTransfer && !transfers.some((transfer) => !blank(transfer.iban))) {
        findings.error("BR-61", "A credit transfer (BT-81 30 or 58) needs the payment account (BT-84).", "paymentInstructions.creditTransfers");
    }
    if (payment.paymentCard && payment.paymentCard.accountNumber.trim().length > 10) {
        findings.error("BR-51", "The card number (BT-87) may show at most the first 6 and the last 4 digits.", "paymentInstructions.paymentCard.accountNumber");
    }
    if (!findings.xrechnung) {
        return;
    }
    const debit = payment.directDebit;
    if (debit) {
        if (blank(debit.mandateReference)) {
            findings.error("PEPPOL-EN16931-R061", "A direct debit needs the mandate reference (BT-89).", "paymentInstructions.directDebit.mandateReference");
        }
        if (blank(debit.creditorId)) {
            findings.error("BR-DE-30", "A direct debit needs the creditor id (BT-90).", "paymentInstructions.directDebit.creditorId");
        }
        if (blank(debit.debitedIban)) {
            findings.error("BR-DE-31", "A direct debit needs the debited account (BT-91).", "paymentInstructions.directDebit.debitedIban");
        }
    }
    if (code === "58") {
        transfers.forEach((transfer, index) => {
            if (!blank(transfer.iban) && !validIban(transfer.iban)) {
                findings.warning("BR-DE-19", `"${transfer.iban}" is not a valid IBAN.`, `paymentInstructions.creditTransfers[${index}].iban`);
            }
        });
    }
    if (isDebit && debit && !blank(debit.debitedIban) && !validIban(debit.debitedIban)) {
        findings.warning("BR-DE-20", `"${debit.debitedIban}" is not a valid IBAN.`, "paymentInstructions.directDebit.debitedIban");
    }
    const hasTransfer = transfers.length > 0;
    const hasCard = payment.paymentCard !== undefined;
    const hasDebit = debit !== undefined;
    if (isTransfer && !hasTransfer) {
        findings.error("BR-DE-23-a", "With a credit transfer code (30, 58) the credit transfer group (BG-17) is needed.", "paymentInstructions.creditTransfers");
    }
    if (isTransfer && (hasCard || hasDebit)) {
        findings.error("BR-DE-23-b", "With a credit transfer code (30, 58) there must be no card (BG-18) and no direct debit (BG-19).", "paymentInstructions");
    }
    if (isCard && !hasCard) {
        findings.error("BR-DE-24-a", "With a card payment code (48, 54, 55) the card group (BG-18) is needed.", "paymentInstructions.paymentCard");
    }
    if (isCard && (hasTransfer || hasDebit)) {
        findings.error("BR-DE-24-b", "With a card payment code (48, 54, 55) there must be no credit transfer (BG-17) and no direct debit (BG-19).", "paymentInstructions");
    }
    if (isDebit && !hasDebit) {
        findings.error("BR-DE-25-a", "With the direct debit code 59 the direct debit group (BG-19) is needed.", "paymentInstructions.directDebit");
    }
    if (isDebit && (hasTransfer || hasCard)) {
        findings.error("BR-DE-25-b", "With the direct debit code 59 there must be no credit transfer (BG-17) and no card (BG-18).", "paymentInstructions");
    }
}

function checkDeliveryDate(findings: Findings, invoice: IEInvoice): void {
    const hasPeriod = !blank(invoice.invoicingPeriod?.start) || !blank(invoice.invoicingPeriod?.end);
    const everyLineHasPeriod = invoice.lines.length > 0 && invoice.lines.every((line) => !blank(line.period?.start) || !blank(line.period?.end));
    if (blank(invoice.delivery?.date) && !hasPeriod && !everyLineHasPeriod) {
        findings.warning("HERP-DELIVERY-DATE", "The invoice names no delivery date (BT-72) and no invoicing or line period; § 14 UStG asks for the date of the supply (BR-DE-TMP-32).", "delivery.date");
    }
    if (!findings.xrechnung || !invoice.invoicingPeriod) {
        return;
    }
    const { start, end } = invoice.invoicingPeriod;
    invoice.lines.forEach((line, index) => {
        if (isIsoDate(start) && isIsoDate(line.period?.start) && (line.period?.start ?? "") < (start ?? "")) {
            findings.error("PEPPOL-EN16931-R110", "The start of the line period must lie within the invoicing period.", `lines[${index}].period.start`);
        }
        if (isIsoDate(end) && isIsoDate(line.period?.end) && (line.period?.end ?? "") > (end ?? "")) {
            findings.error("PEPPOL-EN16931-R111", "The end of the line period must lie within the invoicing period.", `lines[${index}].period.end`);
        }
    });
}

/** BR-DE-18: every line of BT-20 that starts with # is a Skonto line, and a line break follows the last one. */
function checkSkonto(findings: Findings, invoice: IEInvoice): void {
    const text = invoice.paymentTermsText;
    if (text === undefined) {
        return;
    }
    const hashLines = text.split(/\r?\n/).filter((line) => line.trim().startsWith("#"));
    if (hashLines.length === 0) {
        return;
    }
    for (const line of hashLines) {
        if (!SKONTO_LINE.test(line.trim().replace(/\s+/g, " "))) {
            findings.xrechnungError("BR-DE-18", `"${line.trim()}" does not follow the Skonto syntax #SKONTO#TAGE=n#PROZENT=n.nn#[BASISBETRAG=n.nn#].`, "paymentTermsText");
            return;
        }
    }
    const afterLast = text.split(/#[^\r\n]+#/).pop() ?? "";
    if (!/^\s*\n/.test(afterLast)) {
        findings.xrechnungError("BR-DE-18", "A line break must follow the last Skonto line of the payment terms.", "paymentTermsText");
    }
}

// ---- XRechnung ---------------------------------------------------------------------------------------

function checkXRechnung(findings: Findings, invoice: IEInvoice): void {
    const { seller, buyer } = invoice;
    if (!invoice.paymentInstructions) {
        findings.error("BR-DE-1", "XRechnung needs payment instructions (BG-16).", "paymentInstructions");
    }
    const contact = seller.contact;
    if (!contact || (blank(contact.name) && blank(contact.phone) && blank(contact.email))) {
        findings.error("BR-DE-2", "XRechnung needs the seller contact (BG-6).", "seller.contact");
    }
    if (blank(seller.address?.city)) {
        findings.error("BR-DE-3", "XRechnung needs the seller city (BT-37).", "seller.address.city");
    }
    if (blank(seller.address?.postCode)) {
        findings.error("BR-DE-4", "XRechnung needs the seller post code (BT-38).", "seller.address.postCode");
    }
    if (blank(contact?.name)) {
        findings.error("BR-DE-5", "XRechnung needs the seller contact point (BT-41).", "seller.contact.name");
    }
    if (blank(contact?.phone)) {
        findings.error("BR-DE-6", "XRechnung needs the seller contact phone (BT-42).", "seller.contact.phone");
    } else if (((contact?.phone ?? "").match(/[0-9]/g) ?? []).length < 3) {
        findings.warning("BR-DE-27", "The seller contact phone (BT-42) should contain at least three digits.", "seller.contact.phone");
    }
    if (blank(contact?.email)) {
        findings.error("BR-DE-7", "XRechnung needs the seller contact e-mail (BT-43).", "seller.contact.email");
    } else if (!XR_EMAIL.test((contact?.email ?? "").trim())) {
        findings.warning("BR-DE-28", "The seller contact e-mail (BT-43) does not look like an e-mail address.", "seller.contact.email");
    }
    if (blank(buyer.address?.city)) {
        findings.error("BR-DE-8", "XRechnung needs the buyer city (BT-52).", "buyer.address.city");
    }
    if (blank(buyer.address?.postCode)) {
        findings.error("BR-DE-9", "XRechnung needs the buyer post code (BT-53).", "buyer.address.postCode");
    }
    if (invoice.delivery?.address) {
        if (blank(invoice.delivery.address.city)) {
            findings.error("BR-DE-10", "XRechnung needs the deliver-to city (BT-77) with a deliver-to address.", "delivery.address.city");
        }
        if (blank(invoice.delivery.address.postCode)) {
            findings.error("BR-DE-11", "XRechnung needs the deliver-to post code (BT-78) with a deliver-to address.", "delivery.address.postCode");
        }
    }
    if (blank(invoice.buyerReference)) {
        findings.error("BR-DE-15", "XRechnung needs the buyer reference (BT-10), for public buyers the Leitweg-ID.", "buyerReference");
    }
    const taxedCategories: VatCategoryCode[] = ["S", "Z", "E", "AE", "K", "G"];
    const usesTaxedCategory = invoice.lines.some((line) => taxedCategories.includes(line.vatCategory))
        || invoice.vatBreakdown.some((entry) => taxedCategories.includes(entry.category));
    if (usesTaxedCategory && blank(seller.vatId) && blank(seller.taxNumber)) {
        findings.error("BR-DE-16", "XRechnung needs the seller VAT id (BT-31) or tax number (BT-32) with the categories S, Z, E, AE, K and G.", "seller.vatId");
    }
    if (!XRECHNUNG_TYPE_CODES.includes(invoice.typeCode)) {
        findings.warning("BR-DE-17", `XRechnung lists only the type codes ${XRECHNUNG_TYPE_CODES.join(", ")}; ${invoice.typeCode} may be refused.`, "typeCode");
    }
    if (invoice.typeCode === "384" && (invoice.precedingInvoices ?? []).length === 0) {
        findings.warning("BR-DE-26", "A corrected invoice (384) should name the preceding invoice (BG-3).", "precedingInvoices");
    }
    if (!seller.electronicAddress || blank(seller.electronicAddress.address)) {
        findings.error("PEPPOL-EN16931-R020", "XRechnung needs the seller electronic address (BT-34).", "seller.electronicAddress");
    }
    if (!buyer.electronicAddress || blank(buyer.electronicAddress.address)) {
        findings.error("PEPPOL-EN16931-R010", "XRechnung needs the buyer electronic address (BT-49).", "buyer.electronicAddress");
    }
}

// ---- public API --------------------------------------------------------------------------------------

/** Checks the invoice against EN 16931 and, for the profile xrechnung, against XRechnung 3.0. */
export function checkInvoice(invoice: IEInvoice, profile: EInvoiceProfile): IEInvoiceFinding[] {
    const findings = new Findings(profile);
    checkHeader(findings, invoice);
    checkParties(findings, invoice);
    checkLines(findings, invoice);
    checkDocumentAllowancesAndCharges(findings, invoice);
    checkTotals(findings, invoice);
    checkVatBreakdown(findings, invoice);
    checkPayment(findings, invoice);
    checkDeliveryDate(findings, invoice);
    checkSkonto(findings, invoice);
    if (profile === "xrechnung") {
        checkXRechnung(findings, invoice);
    }
    return findings.list;
}
