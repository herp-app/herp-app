import { eur, round2, type TaxDocument, type TaxRate, type TaxScheme } from "./types.js";

export const DEFAULT_TAX_SCHEME: TaxScheme = "domestic";

/** Whether a matrix row names no class — it then applies to every class. */
function forEveryClass(rate: TaxRate): boolean {
    return rate.taxClass === undefined || rate.taxClass === null || rate.taxClass === "";
}

/**
 * The matrix row for (class, scheme, date): the most specific one wins — a row for this very
 * class before a row without a class (which applies to every class, the way EU business and
 * third country are tax-free whatever the article), and among those the latest `validFrom` not
 * after the date. Undefined when the matrix has no row — the position then carries no tax and
 * the log says so.
 */
export function lookupTaxRate(rates: ReadonlyArray<TaxRate>, taxClass: string | undefined, scheme: TaxScheme, date: Date): TaxRate | undefined {
    const day = date.toISOString().slice(0, 10);
    const valid = rates.filter((rate) => rate.taxScheme === scheme && rate.validFrom.slice(0, 10) <= day);
    const latest = (rows: Array<TaxRate>): TaxRate | undefined => rows.sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
    return (taxClass ? latest(valid.filter((rate) => rate.taxClass === taxClass)) : undefined)
        ?? latest(valid.filter(forEveryClass));
}

/** The frozen tax of a position from the matrix row and the net total; a row for every class
 *  records the article's class. */
export function taxDocument(rate: TaxRate, netTotal: number, taxClass?: string): TaxDocument {
    return {
        taxClass: rate.taxClass ?? taxClass,
        taxScheme: rate.taxScheme,
        rate: rate.rate,
        taxKey: rate.taxKey,
        amount: eur(round2(netTotal * rate.rate)),
    };
}

/** EU member states other than Germany, ISO 3166-1 alpha-2 — the countries a customer bills to
 *  under EU rules (reverse charge with a VAT id, else consumer). */
export const EU_COUNTRIES: ReadonlySet<string> = new Set([
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "GR", "HU", "IE", "IT",
    "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
]);

/** What the scheme follows from: the billing address country, the customer type and the VAT id. */
export interface TaxSchemeFacts {
    country?: unknown;
    type?: unknown;
    vatId?: unknown;
}

/**
 * The ONE rule for a customer's tax scheme — the customer workflow (node deriveTaxScheme), the
 * price resolution of an inquiry with an unsaved customer and the sync all take it from here.
 * Germany or no country -> domestic; an EU country with a business holding a VAT id -> EU
 * business (reverse charge); another EU country -> EU consumer; anywhere else -> third country.
 */
export function taxSchemeOf(facts: TaxSchemeFacts): TaxScheme {
    const country = typeof facts.country === "string" ? facts.country.trim().toUpperCase() : "";
    if (country === "" || country === "DE") return "domestic";
    if (!EU_COUNTRIES.has(country)) return "thirdCountry";
    const vatId = typeof facts.vatId === "string" && facts.vatId.trim().length > 0;
    return facts.type === "business" && vatId ? "euB2b" : "euB2c";
}
