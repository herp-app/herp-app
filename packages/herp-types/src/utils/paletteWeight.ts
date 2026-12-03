/**
 * @file The weight of a palette entry of an app: where the search palette lists it among the other
 * hits, higher lists higher. A whole number from 0 to 800; without one an entry gets 500. The web's
 * built-in sources have fixed weights: the calculator 900 (it only answers an expression),
 * navigation 400 and records 300, so an entry without a weight lists above navigation and records.
 * The core checks it when it stores the entry, the app SDK when an app declares it.
 */

export const PALETTE_ENTRY_WEIGHT_MIN = 0;
export const PALETTE_ENTRY_WEIGHT_MAX = 800;
/** The weight of an entry that names none: above navigation and records. */
export const PALETTE_ENTRY_WEIGHT_DEFAULT = 500;

/** Whether the value is a valid weight of a palette entry. */
export function isValidPaletteWeight(weight: unknown): weight is number {
    return typeof weight === "number" && Number.isInteger(weight) && weight >= PALETTE_ENTRY_WEIGHT_MIN && weight <= PALETTE_ENTRY_WEIGHT_MAX;
}
