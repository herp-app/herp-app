import { eur, round2, type TaxDocument, type TaxRate, type TaxScheme } from "./types.js";

export const DEFAULT_TAX_SCHEME: TaxScheme = "domestic";

/**
 * The matrix row for (class, scheme, date): the latest `validFrom` not after the date. Undefined
 * when the matrix has no row — the position then carries no tax and the log says so.
 */
export function lookupTaxRate(rates: ReadonlyArray<TaxRate>, taxClass: string, scheme: TaxScheme, date: Date): TaxRate | undefined {
    const day = date.toISOString().slice(0, 10);
    return rates
        .filter((rate) => rate.taxClass === taxClass && rate.taxScheme === scheme && rate.validFrom.slice(0, 10) <= day)
        .sort((a, b) => b.validFrom.localeCompare(a.validFrom))[0];
}

/** The frozen tax of a position from the matrix row and the net total. */
export function taxDocument(rate: TaxRate, netTotal: number): TaxDocument {
    return {
        taxClass: rate.taxClass,
        taxScheme: rate.taxScheme,
        rate: rate.rate,
        taxKey: rate.taxKey,
        amount: eur(round2(netTotal * rate.rate)),
    };
}
