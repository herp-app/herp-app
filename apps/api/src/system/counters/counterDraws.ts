import type { Expression } from "herp-expressions";
import type { PreparedFieldValues } from "../schemas/ISchema.js";
import type { ICounterDraw } from "./CounterService.js";
import type { ICounterDrawRequest } from "./counterScope.js";

/**
 * @file Drawing counter numbers in a field's preparation pass and giving them back when the write
 * they were drawn for fails. Kept apart from CounterService so the schema layer reaches the
 * service only when a draw actually happens (lazy import, no module cycle). Which counter a
 * scoped index draws from is worked out in counterScope.ts (`counterDrawsOf`).
 */

/** What a field's preparation result carries once it drew counter numbers. */
export interface IPreparedCounters {
    /** Drawn values by draw key (`indexDrawKey`: the counter name, with the scope for a scoped
     *  index) — handed to the resolver as `indices`. */
    indices: Record<string, number>;
    /** The draws themselves, so a failed write can give them back. */
    counterDraws: Array<ICounterDraw>;
}

/**
 * The distinct counter names a parsed format uses (`{{index(name;length)}}`). A scoped index counts
 * with its base name: the counters it draws from are `name:<scope values>`.
 */
export function counterNamesOf(expressions: ReadonlyArray<Expression>): Array<string> {
    const names = new Set<string>();
    for (const expression of expressions) {
        if (expression.type === "index" && expression.indexName.length > 0) {
            names.add(expression.indexName);
        }
    }
    return [...names];
}

/**
 * Draws one value per counter and hands it in under the key of each request that names the
 * counter. A counter named twice in one format gets one value.
 */
export async function drawCounters(requests: ReadonlyArray<ICounterDrawRequest>): Promise<IPreparedCounters> {
    const { default: CounterService } = await import("./CounterService.js");
    const indices: Record<string, number> = {};
    const counterDraws: Array<ICounterDraw> = [];
    const drawn = new Map<string, number>();
    for (const { key, counterName } of requests) {
        let value = drawn.get(counterName);
        if (value === undefined) {
            const draw = await CounterService.getInstance().next(counterName);
            value = draw.value;
            drawn.set(counterName, value);
            counterDraws.push(draw);
        }
        indices[key] = value;
    }
    return { indices, counterDraws };
}

/** Every counter draw recorded in a preparation pass. */
export function collectCounterDraws(prepared?: PreparedFieldValues): Array<ICounterDraw> {
    const draws: Array<ICounterDraw> = [];
    for (const result of prepared?.values() ?? []) {
        collectFrom(result, draws, 0);
    }
    return draws;
}

/**
 * Gives back every number a preparation pass drew — call when the write it was prepared for
 * fails. Compare-and-swap per counter (CounterService.release): a number someone drew after it
 * stays a gap, which is logged. Never throws, so the original error reaches the caller.
 */
export async function releaseCounterDraws(prepared?: PreparedFieldValues): Promise<void> {
    const draws = collectCounterDraws(prepared);
    if (draws.length === 0) { return; }
    const { default: CounterService } = await import("./CounterService.js");
    // Latest first: two values of one counter can only both be given back in reverse order.
    for (const draw of draws.reverse()) {
        try {
            await CounterService.getInstance().release(draw);
        } catch {
            // the gap stays; the write's own error is what the caller needs to see
        }
    }
}

/** Results may nest a sub-schema's own preparation map (dynamic document values). */
function collectFrom(result: unknown, draws: Array<ICounterDraw>, depth: number): void {
    if (depth > 8 || result === null || typeof result !== "object") { return; }
    if (result instanceof Map) {
        for (const nested of result.values()) { collectFrom(nested, draws, depth + 1); }
        return;
    }
    const counterDraws = (result as Partial<IPreparedCounters>).counterDraws;
    if (Array.isArray(counterDraws)) {
        draws.push(...counterDraws);
    }
}
