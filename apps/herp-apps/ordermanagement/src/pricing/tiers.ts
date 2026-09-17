import type { PriceCandidate, PriceTable, PriceTier, TableLevel } from "./types.js";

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

/** The tiers a provider calculated for the article; undefined when there are none. */
export function calculatedTiers(table: PriceTable | undefined): Array<PriceTier> | undefined {
    const calculated = table?.calculated?.tiers;
    return Array.isArray(calculated) && calculated.length > 0 ? calculated : undefined;
}

/**
 * The tiers an article shows as its price: the set tiers; without any, the tiers a provider
 * calculated for it. An article whose set tiers are empty is priced by its calculation — the set
 * tiers are the place to deviate from it, not a precondition. (The position's resolution keeps
 * the two apart as separate sources, see `loadContext`.)
 */
export function effectiveTiers(table: PriceTable | undefined): Array<PriceTier> | undefined {
    return setTiers(table) ?? calculatedTiers(table);
}

export function hasTiers(table: PriceTable | undefined): boolean {
    return effectiveTiers(table) !== undefined;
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
