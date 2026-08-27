import type { IMeasureValue } from "herp-types";
import type { ITransformerMeasure } from "../interfaces/interfaces.js";
import type { TransformContext } from "./index.js";

/**
 * Converts between an external scalar column and herp's measure value
 * `{amount, unit}` (`baseAmount` is intentionally left out — the server
 * recomputes it on write).
 *
 * The unit comes either from a fixed `unit:` key or from the source row's
 * `unitColumn` mapped through `unitMap` (external key → herp unit key).
 * Unmappable units follow resolve's fallback/mandatory semantics: use the
 * configured fallback, otherwise drop the value so a `mandatory: true`
 * mapping skips the row. Every unmappable unit is recorded in the run report.
 *
 * toTable extracts the amount and — when `toTable.unitColumn` is declared —
 * additionally writes the reverse-mapped external unit key to that column.
 */
export default async function measure(
    transformer: ITransformerMeasure,
    ctx: TransformContext,
    valueToHandle: unknown,
    row?: unknown,
): Promise<unknown> {
    if (ctx.direction === "toHerp") return toHerp(transformer, ctx, valueToHandle, row);
    return toTable(transformer, ctx, valueToHandle);
}

/**
 * herp-unit → external-unit reverse of a `unitMap`, inverted once per
 * transformer config (the parsed definition object is stable across rows)
 * instead of a linear `Object.keys().find` scan per row. When two external
 * keys map to the same herp unit the FIRST one wins — matching the previous
 * find() behavior.
 */
const invertedUnitMaps = new WeakMap<Record<string, string>, Map<string, string>>();

function invertedUnitMap(unitMap: Record<string, string>): Map<string, string> {
    let inverted = invertedUnitMaps.get(unitMap);
    if (!inverted) {
        inverted = new Map();
        for (const [external, herpUnit] of Object.entries(unitMap)) {
            if (!inverted.has(herpUnit)) inverted.set(herpUnit, external);
        }
        invertedUnitMaps.set(unitMap, inverted);
    }
    return inverted;
}

function toHerp(
    transformer: ITransformerMeasure,
    ctx: TransformContext,
    valueToHandle: unknown,
    row?: unknown,
): IMeasureValue | undefined {
    if (valueToHandle === undefined || valueToHandle === null || valueToHandle === "") {
        return undefined;
    }
    const amount = typeof valueToHandle === "number" ? valueToHandle : Number(valueToHandle);
    if (Number.isNaN(amount)) {
        ctx.report?.add({
            kind: "invalidAmount",
            value: valueToHandle,
            message: `measure amount "${String(valueToHandle)}" is not a number`,
        });
        return undefined;
    }

    let unit = transformer.unit;
    if (!unit) {
        const external =
            transformer.unitColumn && row && typeof row === "object"
                ? (row as Record<string, unknown>)[transformer.unitColumn]
                : undefined;
        unit =
            external === undefined || external === null
                ? undefined
                : transformer.unitMap?.[String(external)];
        if (!unit) {
            ctx.report?.add({
                kind: "unmappableUnit",
                field: transformer.unitColumn,
                value: external,
                message: `external unit "${String(external)}" has no unitMap entry`,
            });
            unit = transformer.toHerp?.fallBackUnit;
            // Without a fallback the value is dropped — a `mandatory: true`
            // mapping then skips the whole row (resolve semantics).
            if (!unit) return undefined;
        }
    }
    return { amount, unit };
}

function toTable(
    transformer: ITransformerMeasure,
    ctx: TransformContext,
    valueToHandle: unknown,
): unknown {
    if (valueToHandle === undefined || valueToHandle === null) return undefined;

    let amount: unknown;
    let herpUnit: string | undefined;
    if (typeof valueToHandle === "object") {
        // A stored measure value; Partial because the engine hands through
        // whatever the document holds — malformed shapes must not crash.
        const value = valueToHandle as Partial<IMeasureValue>;
        amount = value.amount;
        herpUnit = typeof value.unit === "string" ? value.unit : undefined;
    } else {
        amount = valueToHandle;
    }

    const cfg = transformer.toTable;
    if (cfg?.unitColumn && ctx.emitColumn) {
        let external: unknown =
            herpUnit !== undefined && transformer.unitMap
                ? invertedUnitMap(transformer.unitMap).get(herpUnit)
                : undefined;
        if (external === undefined) {
            ctx.report?.add({
                kind: "unmappableUnit",
                field: cfg.unitColumn,
                value: herpUnit,
                message: `herp unit "${String(herpUnit)}" has no unitMap entry`,
            });
            external = cfg.fallBackUnit;
        }
        if (external !== undefined) ctx.emitColumn(cfg.unitColumn, external);
    }
    return amount;
}
