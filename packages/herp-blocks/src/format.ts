/**
 * @file Presentation of bound values: a block SAYS how a value reads
 * (`format: "currency"`), it never computes one. Amounts, sums and dates are
 * decided upstream — the workflow writes them — and only get their printed
 * shape here, the same in every target (PDF, e-mail, website).
 */

export type ValueFormat = "currency" | "number" | "percent" | "date" | "dateLong";

/** herp's measure shape (`{ amount, unit }`), e.g. a price in EUR. */
interface IMeasureLike {
    amount: number;
    unit?: string;
}

function isMeasure(value: unknown): value is IMeasureLike {
    return typeof value === "object" && value !== null
        && typeof (value as { amount?: unknown }).amount === "number";
}

function toNumber(value: unknown): number | undefined {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (isMeasure(value)) return value.amount;
    if (typeof value === "string" && value.trim().length > 0) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : undefined;
    }
    return undefined;
}

function toDate(value: unknown): Date | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
    if (typeof value === "string" || typeof value === "number") {
        const date = new Date(value);
        return Number.isNaN(date.getTime()) ? undefined : date;
    }
    return undefined;
}

/** A measure's unit when it is an ISO currency code, else the default. */
function currencyOf(value: unknown, fallback: string): string {
    if (isMeasure(value) && typeof value.unit === "string" && /^[A-Z]{3}$/.test(value.unit)) return value.unit;
    return fallback;
}

/**
 * The printed form of `value`, or `undefined` when it does not fit the format
 * — the caller then prints it as it is. A misbound value must show up on the
 * page as what it is, not vanish into an empty cell.
 */
export function formatValue(value: unknown, format: ValueFormat, locale: string, currency: string): string | undefined {
    switch (format) {
        case "currency": {
            const amount = toNumber(value);
            if (amount === undefined) return undefined;
            return new Intl.NumberFormat(locale, { style: "currency", currency: currencyOf(value, currency) }).format(amount);
        }
        case "number": {
            const amount = toNumber(value);
            if (amount === undefined) return undefined;
            // A quantity reads without its unit here; the column label names it.
            return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(amount);
        }
        case "percent": {
            // Rates are stored as fractions (0.19), as the tax documents do.
            const rate = toNumber(value);
            if (rate === undefined) return undefined;
            return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 2 }).format(rate);
        }
        case "date": {
            const date = toDate(value);
            if (!date) return undefined;
            return new Intl.DateTimeFormat(locale, { day: "numeric", month: "numeric", year: "numeric" }).format(date);
        }
        case "dateLong": {
            const date = toDate(value);
            if (!date) return undefined;
            return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
        }
        default:
            return undefined;
    }
}
