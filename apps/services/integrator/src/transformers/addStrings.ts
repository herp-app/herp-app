import type { ITransformerAddStrings } from "../interfaces/interfaces.js";

export default function addStrings(
    transformer: ITransformerAddStrings,
    valueToHandle: string,
    valueBefore?: unknown,
): string {
    if (!valueToHandle && (valueBefore === undefined || valueBefore === null || valueBefore === "")) {
        return "";
    }

    const prefix = transformer.prefix ?? "";
    const suffix = transformer.suffix ?? "";
    const newValue = `${prefix}${(valueToHandle ?? "").trim()}${suffix}`;

    if (transformer.mode === "prepend" && valueBefore != null && valueBefore !== "") {
        return newValue + String(valueBefore);
    }
    if (valueBefore != null && valueBefore !== "") {
        return String(valueBefore) + newValue;
    }
    return newValue;
}
