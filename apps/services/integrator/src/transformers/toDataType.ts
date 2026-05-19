import type { ITransformerToDataType } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";

export default function toDataType(
    transformer: ITransformerToDataType,
    ctx: TransformContext,
    valueToHandle: unknown,
): unknown {
    if (valueToHandle === undefined || valueToHandle === null) {
        if (ctx.mandatory && transformer.dataType === "date") return new Date();
        return valueToHandle;
    }
    switch (transformer.dataType) {
        case "date":
            return new Date(String(valueToHandle));
        case "string":
            return String(valueToHandle);
        case "number": {
            const n = Number(valueToHandle);
            return Number.isNaN(n) ? undefined : n;
        }
        case "boolean":
            if (typeof valueToHandle === "boolean") return valueToHandle;
            if (typeof valueToHandle === "number") return valueToHandle !== 0;
            return ["true", "1", "yes", "y"].includes(String(valueToHandle).toLowerCase());
    }
}
