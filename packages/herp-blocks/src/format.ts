import { formatInZone } from "herp-times";

/**
 * @file Presentation of bound values: a block SAYS how a value reads
 * (`format: "currency"`), it never computes one. Amounts, sums and dates are
 * decided upstream — the workflow writes them — and only get their printed
 * shape here, the same in every target (PDF, e-mail, website).
 *
 * A short date follows the date pattern the caller hands in (the translation's
 * `dateInputFormat`, so a document reads its dates like herp's screens do).
 * A day ("2026-12-03") is printed as that day and never moved into a zone.
 */

export type ValueFormat = "currency" | "price" | "number" | "percent" | "date" | "dateLong";

/** How dates print. Both are optional: without them a date reads as before. */
export interface IDateFormatting {
    /** date-fns tokens such as "dd.MM.yyyy". Missing or unusable: the short date of the locale. */
    datePattern?: string;
    /** The zone an instant is shown in. Missing: the zone of the process. */
    timeZone?: string;
}

/** A day as herp stores a date-only field. */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A day as the UTC midnight it starts with: `undefined` when the value is no
 * day text, `null` when it looks like one that does not exist (2026-02-31).
 */
function dayOf(value: unknown): Date | null | undefined {
    if (typeof value !== "string") return undefined;
    const match = DAY.exec(value.trim());
    if (!match) return undefined;
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = new Date(Date.UTC(year, month - 1, day));
    const exists = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
    return exists ? date : null;
}

/** The zone the process runs in, which an instant used without a zone of its own. */
function processZone(): string {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** The date in the pattern, or `undefined` when the pattern holds a token herp-times does not know. */
function patterned(date: Date, zone: string, locale: string, pattern: string): string | undefined {
    try {
        return formatInZone(date, zone, locale, pattern);
    } catch {
        return undefined;
    }
}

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
export function formatValue(value: unknown, format: ValueFormat, locale: string, currency: string, dates?: IDateFormatting): string | undefined {
    switch (format) {
        case "currency": {
            const amount = toNumber(value);
            if (amount === undefined) return undefined;
            return new Intl.NumberFormat(locale, { style: "currency", currency: currencyOf(value, currency) }).format(amount);
        }
        case "price": {
            // A unit price may carry up to four decimals (price per 1000, a price taken out of a
            // gross price): printed as stated, so the document shows what an e-invoice states.
            const amount = toNumber(value);
            if (amount === undefined) return undefined;
            return new Intl.NumberFormat(locale, {
                style: "currency", currency: currencyOf(value, currency), minimumFractionDigits: 2, maximumFractionDigits: 4,
            }).format(amount);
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
        case "date":
        case "dateLong": {
            const day = dayOf(value);
            if (day === null) return undefined;
            const date = day ?? toDate(value);
            if (!date) return undefined;
            // A day is read in UTC, where its midnight lies, so it stays that day in every zone.
            const zone = day ? "UTC" : dates?.timeZone;
            const pattern = dates?.datePattern?.trim();
            if (format === "date" && pattern) {
                const printed = patterned(date, zone ?? processZone(), locale, pattern);
                if (printed !== undefined) return printed;
            }
            const options: Intl.DateTimeFormatOptions = format === "date"
                ? { day: "numeric", month: "numeric", year: "numeric" }
                : { weekday: "long", day: "numeric", month: "long", year: "numeric" };
            return new Intl.DateTimeFormat(locale, zone ? { ...options, timeZone: zone } : options).format(date);
        }
        default:
            return undefined;
    }
}
