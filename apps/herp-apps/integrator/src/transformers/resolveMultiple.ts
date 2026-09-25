import type { ITransformerResolveMultiple } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";
import { lookupToTable } from "./lookupToTable.js";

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

    // toTable — resolve's toTable lookup applied per array element (shared
    // via lookupToTable): dereference herp hids, run the lookupQuery for each
    // element, collect the configured column. Elements are resolved in
    // parallel; repeated hids hit `herp.get` only once per call.
    const cfg = transformer.toTable;
    if (!cfg) return undefined;

    const elements = Array.isArray(valueToHandle) ? valueToHandle : [valueToHandle];
    const derefCache: Map<string, ReturnType<TransformContext["herp"]["get"]>> = new Map();
    const results = await Promise.all(
        elements.map((element) => lookupToTable(cfg, ctx, element, derefCache)),
    );
    const resolved = results.flatMap((r) => (r.resolved ? [r.value] : []));

    if (resolved.length === 0) {
        if (transformer.reportFallback !== false) {
            ctx.report?.add({
                kind: "resolveFallback",
                field: cfg.columnName,
                value: valueToHandle,
                message: "no element resolved, fallback used",
            });
        }
        return cfg.fallBackValue;
    }
    // The toTable target is a scalar SQL bind / CSV cell — a JS array must
    // never flow into it, so the values are ALWAYS joined into one string;
    // `join` only overrides the default "," separator.
    return resolved.join(cfg.join ?? ",");
}
