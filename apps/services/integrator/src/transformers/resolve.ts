import type { ITransformerResolve } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";

export default async function resolve(
    transformer: ITransformerResolve,
    ctx: TransformContext,
    valueToHandle: unknown,
    _valueBefore?: unknown,
): Promise<unknown> {
    if (valueToHandle === undefined || valueToHandle === null) {
        if (!ctx.mandatory) return undefined;
        return ctx.direction === "toHerp"
            ? transformer.toHerp?.fallBackValue
            : transformer.toTable?.fallBackValue;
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
        return cfg.fallBackValue;
    }

    // toTable
    const cfg = transformer.toTable;
    if (!cfg) return undefined;
    let valueToSearch: unknown = valueToHandle;

    // dereference herp _hid → field value first
    if (typeof valueToHandle === "string" && valueToHandle.startsWith("Content__")) {
        try {
            const doc = await ctx.herp.get(valueToHandle);
            if (doc) valueToSearch = doc.values[cfg.herpField];
        } catch (e) {
            console.warn(`resolve(toTable): dereference ${valueToHandle}`, (e as Error).message);
        }
    }

    if (valueToSearch === undefined || valueToSearch === null || valueToSearch === "") {
        return cfg.fallBackValue;
    }

    if (cfg.valueFnc) {
        valueToSearch = await ctx.valueFns.apply(cfg.valueFnc, valueToSearch);
    }

    try {
        const rows = await ctx.adapter.lookup(cfg.lookupQuery, { value: valueToSearch });
        if (rows.length >= 1 && rows[0][cfg.columnName] != null) {
            return rows[0][cfg.columnName];
        }
    } catch (e) {
        console.warn(`resolve(toTable): lookup error`, (e as Error).message);
    }
    return cfg.fallBackValue;
}
