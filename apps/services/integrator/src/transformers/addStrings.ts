import type { ITransformerAddStrings, SyncDirection } from "../interfaces/interfaces.js";

export default async function addStrings(transformer: ITransformerAddStrings, options: {direction: SyncDirection},  valueToHandle: string, valueBefore?: unknown) {
    if (!valueToHandle && !valueBefore) {
        return "";
    }

    const newValue = `${transformer.prefix ? transformer.prefix : ""}${valueToHandle.trim()}${transformer.suffix ? transformer.suffix : ""}`;

    // option for prepend the string
    if (transformer.mode === "prepend" && valueBefore) {
        return newValue + valueBefore;
    }

    // default is append the string
    if (valueBefore) {
        return valueBefore + newValue;
    }
    
    // when no valueBefore is given.
    return newValue;
}