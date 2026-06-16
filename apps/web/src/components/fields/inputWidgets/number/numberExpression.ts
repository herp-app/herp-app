import { evaluate } from "mathjs";

/**
 * Shared parsing for number input widgets. A user may type a plain number or an
 * arithmetic expression (e.g. "10*2", "5 + 3", "(1+2)/3") and the widget resolves
 * it to a number. Every number widget uses these helpers so calculation behaves
 * identically across them.
 */

/** Normalise a locale decimal separator (e.g. ",") to "." so mathjs can parse it. */
function normalise(input: string, decimalSeparator: string): string {
    const trimmed = input.trim();
    return decimalSeparator && decimalSeparator !== "."
        ? trimmed.split(decimalSeparator).join(".")
        : trimmed;
}

/**
 * Evaluate a number field's raw input, which may be an arithmetic expression.
 * Returns the computed finite number, or null when the input is empty or cannot
 * be evaluated (e.g. mid-typing "10*").
 */
export function evaluateNumberExpression(input: string, decimalSeparator = "."): number | null {
    const normalised = normalise(input, decimalSeparator);
    if (normalised === "") return null;
    try {
        const result = evaluate(normalised);
        return typeof result === "number" && isFinite(result) ? result : null;
    } catch {
        return null;
    }
}

/**
 * True when the raw input is just a plain number (no operators), so it can be
 * committed live while typing; expressions are only resolved on blur/commit.
 */
export function isPlainNumber(input: string, decimalSeparator = "."): boolean {
    const normalised = normalise(input, decimalSeparator);
    if (normalised === "") return false;
    return !isNaN(Number(normalised));
}
