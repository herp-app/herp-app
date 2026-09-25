import type { ITransformerResolve } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";
import { lookupToTable } from "./lookupToTable.js";

export default async function resolve(
    transformer: ITransformerResolve,
    ctx: TransformContext,
    valueToHandle: unknown,
    _valueBefore?: unknown,
): Promise<unknown> {
    if (valueToHandle === undefined || valueToHandle === null) {
        if (!ctx.mandatory) return undefined;
        const fallBack =
            ctx.direction === "toHerp"
                ? transformer.toHerp?.fallBackValue
                : transformer.toTable?.fallBackValue;
        if (fallBack !== undefined && transformer.reportFallback !== false) {
            ctx.report?.add({
                kind: "resolveFallback",
                message: "mandatory value missing, fallback used",
            });
        }
        return fallBack;
    }

    if (ctx.direction === "toHerp") {
        const cfg = transformer.toHerp;
        if (!cfg) return undefined;
        const [bundle, entity] = cfg.entity.split("__");
        let valueToSearch: unknown = valueToHandle;
        if (cfg.valueFnc) {
            valueToSearch = await ctx.valueFns.apply(cfg.valueFnc, valueToHandle);
        }

        try {
            const result = await ctx.herp.listRaw(bundle, entity, {
                filter: JSON.stringify({ fields: { [cfg.fieldName]: { $eq: valueToSearch } } }),
            });
            if (result.data.length >= 1) return result.data[0]._hid;
        } catch (e) {
            console.warn(
                `resolve(toHerp): ${bundle}__${entity}.${cfg.fieldName}=${String(valueToSearch)}`,
                (e as Error).message,
            );
        }
        if (transformer.reportFallback !== false) {
            ctx.report?.add({
                kind: "resolveFallback",
                field: cfg.fieldName,
                value: valueToSearch,
                message: `no ${cfg.entity} match, fallback used`,
            });
        }
        return cfg.fallBackValue;
    }

    // toTable
    const cfg = transformer.toTable;
    if (!cfg) return undefined;

    const result = await lookupToTable(cfg, ctx, valueToHandle);
    // `=== true`: without strictNullChecks tsc only narrows the negation
    // of a boolean discriminant on an explicit comparison.
    if (result.resolved === true) return result.value;
    // An empty value after dereference is not a lookup miss — fall back
    // without a report entry (pre-helper behavior).
    if (result.reason === "empty") return cfg.fallBackValue;
    if (transformer.reportFallback !== false) {
        ctx.report?.add({
            kind: "resolveFallback",
            field: cfg.columnName,
            value: result.valueSearched ?? valueToHandle,
            message: "lookup found no match, fallback used",
        });
    }
    return cfg.fallBackValue;
}
