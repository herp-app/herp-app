import type { ITransformerResolveMultiple } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";

export default async function resolveMultiple(
    transformer: ITransformerResolveMultiple,
    ctx: TransformContext,
    valueToHandle: unknown,
    _valueBefore?: unknown,
): Promise<unknown> {
    if (valueToHandle === undefined || valueToHandle === null) return undefined;

    if (ctx.direction === "toHerp") {
        const cfg = transformer.toHerp;
        if (!cfg) return [];
        const [bundle, entity] = cfg.entity.split("__");

        const subRows = await ctx.adapter.lookup(cfg.query, { columnName: valueToHandle });
        const values: unknown[] = [];
        for (const row of subRows) {
            let raw = row[cfg.columnName];
            if (cfg.valueFnc) raw = await ctx.valueFns.apply(cfg.valueFnc, raw, valueToHandle);
            values.push(raw);
        }
        if (values.length === 0) return [];

        try {
            const results = await ctx.herp.list(bundle, entity, {
                filter: JSON.stringify({ fields: { [cfg.fieldName]: { $in: values } } }),
            });
            return results.data.map((d) => d._hid);
        } catch (e) {
            console.warn(
                `resolveMultiple(toHerp): ${bundle}__${entity}.${cfg.fieldName}`,
                (e as Error).message,
            );
            return [];
        }
    }

    // toTable direction is not supported yet — return fallback if defined.
    return transformer.toTable?.fallBackValue;
}
