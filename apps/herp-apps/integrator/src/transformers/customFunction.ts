import type { ITransformerCustomFunction } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";

export default async function customFunction(
    transformer: ITransformerCustomFunction,
    ctx: TransformContext,
    valueToHandle: unknown,
    row: unknown,
): Promise<unknown> {
    const side = ctx.direction === "toHerp" ? transformer.toHerp : transformer.toTable;
    if (!side) return valueToHandle;

    if (side.valueFnc && (await ctx.valueFns.has(side.valueFnc))) {
        // Third argument: the per-row run-report sink (may be undefined) so
        // custom code can add its own report rows.
        const result = await ctx.valueFns.apply(side.valueFnc, valueToHandle, row, ctx.report);
        if (result !== undefined && result !== null && result !== "") return result;
        return side.fallBackValue ?? result;
    }
    return side.fallBackValue ?? valueToHandle;
}
