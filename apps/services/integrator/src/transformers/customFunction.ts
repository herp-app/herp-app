import { ITransformerCustomFunction, SyncDirection } from "../interfaces/interfaces";
import { valueFnc } from "./transformerHelper";

export default async function customFunction(transformer: ITransformerCustomFunction, options: {direction: SyncDirection},  valueToHandle: unknown, row: unknown) {
    if (!valueToHandle) {
        return "";
    }

    if (options.direction === "toHerp") {
        if (transformer.toHerp.valueFnc) {
            return await valueFnc(transformer.toHerp.valueFnc, valueToHandle, row);
        }

        return transformer.toHerp.fallBackValue;
    }

    if (options.direction === "toTable") {
        if (transformer.toTable.valueFnc) {
            return await valueFnc(transformer.toTable.valueFnc, valueToHandle, row);
        }

        return transformer.toTable.fallBackValue;
    }
}