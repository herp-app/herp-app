import type { Expression } from "herp-expressions";
import type { PreparedFieldValues } from "../schemas/ISchema.js";
import type { ICounterDraw } from "./CounterService.js";

/**
 * @file Drawing counter numbers in a field's preparation pass and giving them back when the write
 * they were drawn for fails. Kept apart from CounterService so the schema layer reaches the
 * service only when a draw actually happens (lazy import, no module cycle).
 */

/** What a field's preparation result carries once it drew counter numbers. */
export interface IPreparedCounters {
    /** Drawn values by counter name — handed to the resolver as `indices`. */
    indices: Record<string, number>;
    /** The draws themselves, so a failed write can give them back. */
    counterDraws: Array<ICounterDraw>;
}

/** The distinct counter names a parsed format draws from (`{{index(name;length)}}`). */
export function counterNamesOf(expressions: ReadonlyArray<Expression>): Array<string> {
    const names = new Set<string>();
    for (const expression of expressions) {
        if (expression.type === "index" && expression.indexName.length > 0) {
            names.add(expression.indexName);
        }
    }
    return [...names];
}

/** Draws one value per counter name. A name used twice in one format gets one value. */
export async function drawCounters(names: ReadonlyArray<string>): Promise<IPreparedCounters> {
    const { default: CounterService } = await import("./CounterService.js");
    const indices: Record<string, number> = {};
    const counterDraws: Array<ICounterDraw> = [];
    for (const name of names) {
        const draw = await CounterService.getInstance().next(name);
        indices[name] = draw.value;
        counterDraws.push(draw);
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
