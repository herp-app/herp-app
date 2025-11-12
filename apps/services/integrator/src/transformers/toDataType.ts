import type { ITransformerToDataType, SyncDirection } from "../interfaces/interfaces.js";

export default async function toDataType(transformer: ITransformerToDataType, options: {direction: SyncDirection, mandatory: boolean},  valueToHandle: unknown, valueBefore?: unknown) {
    switch (transformer.dataType) {
        case "date":
            if (!valueToHandle && options.mandatory) {
                return new Date();
            }
            return new Date(String(valueToHandle));
        case "string":
            return String(valueToHandle);
        case "number":
            return Number(valueToHandle);
    }
}