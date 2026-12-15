/**
 * @file The colours of the price widgets: the chip of a deviation of set tiers from a provided
 * price, and a tier that follows the provided price. Both come from the accent palette of herp-ui.
 */

/** A linked tier: teal, the dark green of the palette, so it stays apart from the green of a margin. */
export const LINKED_COLOR = "teal";

/** The chip colour of a deviation: red below zero (sold under the provided price), green from zero on (equal, or a margin). */
export function deviationColor(deviationPercent: number): "error" | "green" {
    return deviationPercent < 0 ? "error" : "green";
}
