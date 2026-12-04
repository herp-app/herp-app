import type { CalculatedPrice, Measure, PriceCandidate, PriceTable, PriceTier, TableLevel } from "./types.js";
import { eur, round2 } from "./types.js";

/**
 * @file Tier helpers of the pricing model: which tier a quantity selects, which tiers an article
 * shows, which price level wins and how far set tiers deviate from calculated ones.
 */

/**
 * The tier a quantity falls into: the largest tier quantity not above the requested quantity.
 * Below the smallest tier the smallest applies — a minimum order quantity is an order condition,
 * not a price question. Undefined for an empty table.
 */
export function selectTier(tiers: ReadonlyArray<PriceTier> | undefined, qty: number): PriceTier | undefined {
    if (!tiers?.length) {
        return undefined;
    }
    const sorted = [...tiers].sort((a, b) => a.qty - b.qty);
    let selected = sorted[0];
    for (const tier of sorted) {
        if (tier.qty <= qty) {
            selected = tier;
        } else {
            break;
        }
    }
    return selected;
}

/** The set tiers of a table; undefined when there are none. */
export function setTiers(table: PriceTable | undefined): Array<PriceTier> | undefined {
    return Array.isArray(table?.tiers) && table.tiers.length > 0 ? table.tiers : undefined;
}

/** The tiers of a calculated price; undefined when there are none. */
export function calculatedTiers(calculated: CalculatedPrice | null | undefined): Array<PriceTier> | undefined {
    const tiers = calculated?.tiers;
    return Array.isArray(tiers) && tiers.length > 0 ? tiers : undefined;
}

/**
 * The tiers an article shows as its price: the set tiers; without any, the tiers of its
 * calculated price (the field next to the price table). An article whose set tiers are empty is priced by its calculation — the set
 * tiers are the place to deviate from it, not a precondition. (The position's resolution keeps
 * the two apart as separate sources, see `loadContext`.)
 */
export function effectiveTiers(table: PriceTable | undefined, calculated?: CalculatedPrice | null): Array<PriceTier> | undefined {
    return setTiers(table) ?? calculatedTiers(calculated);
}

/**
 * The candidates in precedence order (most specific first) and the one that wins: the first
 * level with tiers. Levels below the winner stay visible with the reason they lost; empty levels
 * are not candidates at all. A level's table counts with its set tiers only — the loader hands
 * an article's calculated tiers in as a level of their own.
 */
export function chooseTable(levels: ReadonlyArray<TableLevel>, qty: number): { chosen?: PriceCandidate; candidates: Array<PriceCandidate> } {
    const candidates: Array<PriceCandidate> = [];
    let chosen: PriceCandidate | undefined;
    for (const level of levels) {
        const tiers = setTiers(level.table);
        if (!tiers) {
            continue;
        }
        const tier = selectTier(tiers, qty);
        const candidate: PriceCandidate = {
            source: level.source,
            sourceRef: level.ref,
            tierQty: tier?.qty,
            listUnitPrice: tier?.price.amount,
            basis: level.basis,
            tiers,
        };
        if (!chosen) {
            chosen = candidate;
        } else {
            candidate.reason = `replaced by ${chosen.source}`;
        }
        candidates.push(candidate);
    }
    return { chosen, candidates };
}

/**
 * The tier a typed row of the tier editor stands for: quantity above zero and a price of zero or
 * more, with a comma or a point as decimal sign. Undefined while one of them is missing or no number.
 */
export function tierOfDraft(draft: { qty: string; price: string }): PriceTier | undefined {
    const qtyText = draft.qty.trim();
    const priceText = draft.price.trim().replace(",", ".");
    if (!qtyText || !priceText) return undefined;
    const qty = Number(qtyText);
    const price = Number(priceText);
    if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) return undefined;
    return { qty, price: eur(price) };
}

function amountOf(price: Measure | number | undefined): number | undefined {
    if (typeof price === "number") return price;
    return typeof price?.amount === "number" ? price.amount : undefined;
}

/**
 * How far the set tiers deviate from the calculated ones, signed and in percent: negative means
 * the article is sold below its calculation (a loss), positive above it. Over the shared
 * quantities the worst case counts: the most negative deviation when there is one, else the
 * largest positive. Undefined when they share no quantity or one side is empty.
 */
export function deviationPercent(set: ReadonlyArray<PriceTier> | undefined, calculated: ReadonlyArray<PriceTier> | undefined): number | undefined {
    if (!set?.length || !calculated?.length) return undefined;
    let worst: number | undefined;
    for (const tier of set) {
        const match = calculated.find((entry) => entry.qty === tier.qty);
        const setPrice = amountOf(tier.price);
        const calcPrice = amountOf(match?.price);
        if (setPrice === undefined || calcPrice === undefined || calcPrice === 0) continue;
        const deviation = (setPrice - calcPrice) / calcPrice * 100;
        worst = worst === undefined ? deviation : worseDeviation(worst, deviation);
    }
    return worst === undefined ? undefined : round2(worst);
}

/** The deviation that matters more: a loss beats a margin, a larger loss a smaller one, a larger margin a smaller one. */
function worseDeviation(a: number, b: number): number {
    if (a < 0 || b < 0) return Math.min(a, b);
    return Math.max(a, b);
}
