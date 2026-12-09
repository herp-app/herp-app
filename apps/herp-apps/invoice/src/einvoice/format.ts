/**
 * @file Number and date formatting for the CII output, and the exact decimal rounding the checker and
 * the gross helpers share. Amounts are written with two decimals, unit prices with two to four,
 * quantities with up to four (no trailing zeros), percentages with two. Rounding is commercial
 * (half away from zero) and done on the decimal string, so 1.005 becomes 1.01 and not 1.00.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function assertFinite(value: number, what: string): void {
    if (!Number.isFinite(value)) {
        throw new Error(`The ${what} ${String(value)} is not a finite number`);
    }
}

/** Rounds half away from zero to the given decimals, on the decimal representation of the number. */
export function roundHalfUp(value: number, decimals: number): number {
    assertFinite(value, "value");
    const sign = value < 0 ? -1 : 1;
    // toPrecision(15) drops the binary noise (1.005 is stored as 1.00499999…) before the decimal shift.
    const shifted = Number(`${Number(Math.abs(value).toPrecision(15))}e${decimals}`);
    const rounded = Number(`${Math.round(shifted)}e-${decimals}`);
    return rounded === 0 ? 0 : sign * rounded;
}

/** The amount in whole cents. */
export function toCents(value: number): number {
    return Math.round(roundHalfUp(value, 2) * 100);
}

/** Whether the number carries no more than the given decimals (binary noise ignored). */
export function hasAtMostDecimals(value: number, decimals: number): boolean {
    if (!Number.isFinite(value)) {
        return false;
    }
    return Math.abs(roundHalfUp(value, decimals) - value) < 1e-9;
}

function fixed(value: number, decimals: number, what: string): string {
    assertFinite(value, what);
    const text = roundHalfUp(value, decimals).toFixed(decimals);
    return /^-0(\.0+)?$/.test(text) ? text.slice(1) : text;
}

/** An amount with two decimals, e.g. "1234.50". */
export function formatAmount(value: number): string {
    return fixed(value, 2, "amount");
}

/** A unit price with at least two and at most four decimals, e.g. "12.50" or "0.1234". */
export function formatUnitPrice(value: number): string {
    return fixed(value, 4, "unit price").replace(/(\.\d{2}\d*?)0+$/, "$1");
}

/** A quantity with up to four decimals and no trailing zeros, e.g. "10" or "2.5". */
export function formatQuantity(value: number): string {
    return fixed(value, 4, "quantity").replace(/\.?0+$/, "");
}

/** A percentage with two decimals, e.g. "19.00". */
export function formatPercent(value: number): string {
    return fixed(value, 2, "percentage");
}

/** Whether the text is an ISO calendar date "YYYY-MM-DD" that exists. */
export function isIsoDate(value: string | undefined): boolean {
    if (value === undefined) {
        return false;
    }
    const match = ISO_DATE.exec(value);
    if (!match) {
        return false;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** An ISO date in the CII date format 102, e.g. "2026-12-07" becomes "20261207". */
export function formatDate(value: string): string {
    if (!isIsoDate(value)) {
        throw new Error(`The date "${value}" is not an ISO calendar date (YYYY-MM-DD)`);
    }
    return value.replace(/-/g, "");
}
