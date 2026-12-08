import { Query } from "mingo";
import { conditionFields } from "./providedPrices.js";
import type { ProvidedPrice } from "./types.js";

/**
 * @file The condition of a provided price, evaluated: the entry's `filter` is the filter of a price
 * rule, tested against the populated position (`order.customer.*`, `variant.product.*`, the
 * position's own fields). An entry without a condition prices every position it applies to. With
 * one it prices by itself only a position that meets it; any other position can take it by choice.
 * So a condition no position meets makes a price one for a choice only. Kept apart from
 * providedPrices.ts, which the widgets bundle: this one needs mingo.
 */

/**
 * Whether a position meets the condition of an entry. True without a condition. False when the
 * condition cannot be read: a broken one never lets a price in by itself.
 */
export function conditionMatches(entry: Pick<ProvidedPrice, "filter">, context: Record<string, unknown>): boolean {
    const fields = conditionFields(entry);
    if (fields === undefined) return true;
    if (fields === null) return false;
    try {
        return new Query(fields).test(context);
    } catch {
        return false;
    }
}
