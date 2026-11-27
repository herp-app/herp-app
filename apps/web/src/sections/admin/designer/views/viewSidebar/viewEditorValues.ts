import { getHid } from "../../../../../utils/helper";

/**
 * @file Small helpers of the mappings between a view type configuration and the values of its
 * editor form (planner, calendar). The configuration can hold loaded objects, the form holds hids.
 */

export type Plain = Record<string, unknown>;

/** The value as a plain object, or undefined when it is none (also for a list). */
export function asPlain(value: unknown): Plain | undefined {
    return value && typeof value === "object" && !Array.isArray(value) ? value as Plain : undefined;
}

/** The hid of a reference, or undefined for an empty one. */
export function hidOf(value: unknown): string | undefined {
    return getHid(value) || undefined;
}

/** A copy without the keys that have no value. */
export function withoutEmpty(record: Plain): Plain {
    return Object.fromEntries(Object.entries(record).filter(([, value]) => value !== undefined));
}

/** A finite number, or undefined. */
export function finiteNumberOf(value: unknown): number | undefined {
    return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

/**
 * A day of the week as the weekday enumeration of the form holds it ("1" to "7"), or undefined
 * for a value that is no day.
 */
export function weekdayToForm(value: unknown): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    const day = Number(value);
    return Number.isInteger(day) && day >= 1 && day <= 7 ? String(day) : undefined;
}
