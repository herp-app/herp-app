import type { ITransformerAddStrings } from "../interfaces/interfaces.js";

export default function addStrings(
    transformer: ITransformerAddStrings,
    valueToHandle: unknown,
    valueBefore?: unknown,
): unknown {
    // null/undefined skip: return the value as-is so the caller treats the
    // entry as "nothing produced" and the accumulated valueBefore at the
    // target path stays untouched.
    if (valueToHandle === undefined || valueToHandle === null) return valueToHandle;

    // Scalars are coerced — numeric/boolean source columns (Firebird NUMERIC
    // etc.) must not break a chained string assembly (e.g. a phone number
    // built from three columns where the middle one is numeric). Anything
    // non-scalar passes through unchanged.
    if (
        typeof valueToHandle !== "string" &&
        typeof valueToHandle !== "number" &&
        typeof valueToHandle !== "boolean"
    ) {
        return valueToHandle;
    }
    const text = String(valueToHandle);

    if (!text && (valueBefore === undefined || valueBefore === null || valueBefore === "")) {
        return "";
    }

    const prefix = transformer.prefix ?? "";
    const suffix = transformer.suffix ?? "";
    const newValue = `${prefix}${text.trim()}${suffix}`;

    if (transformer.mode === "prepend" && valueBefore != null && valueBefore !== "") {
        return newValue + String(valueBefore);
    }
    if (valueBefore != null && valueBefore !== "") {
        return String(valueBefore) + newValue;
    }
    return newValue;
}
