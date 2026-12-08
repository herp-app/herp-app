import type { Measure, PriceCandidate, PriceTable, PriceTier, TableLevel } from "./types.js";
import { eur, round2 } from "./types.js";

/**
 * @file Tier helpers of the pricing model: which tier a quantity selects, which price level wins,
 * tiers as the widgets write them (`cleanTiers`) and how far set tiers deviate from the tiers of a
 * provided price (each set tier against the provided tier that applies at its quantity). The tiers
 * an article shows and the tiers that follow a provided price are in providedPrices.ts
 * (`articleTiers`, `resolveTiers`).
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

/**
 * The candidates in precedence order (most specific first) and the one that wins: the first
 * level with tiers that is not for a choice only (`byChoice`, a provided price whose condition the
 * position does not meet). Levels below the winner stay visible with the reason they lost; empty levels
 * are not candidates at all. A level's table counts with its set tiers only — the loader hands
 * the provided prices in as levels of their own, and the tiers of a linked table as its set tiers.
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
            label: level.label,
            providerRef: level.providerRef,
            tiers,
        };
        if (level.byChoice) {
            // Its condition does not match: offered, never taken by itself.
            candidate.byChoice = true;
            candidate.reason = "only by choice: its condition does not match this position";
        } else if (!chosen) {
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
 * more, with a comma or a point as decimal sign. A row with a quantity and no price follows the
 * provided price when there is one (`provided`): it is a linked tier at the provided tier that
 * applies at its quantity. Undefined while the quantity is missing or one of them is no number.
 */
export function tierOfDraft(draft: { qty: string; price: string }, provided?: ReadonlyArray<PriceTier>): PriceTier | undefined {
    const qtyText = draft.qty.trim();
    const priceText = draft.price.trim().replace(",", ".");
    if (!qtyText) return undefined;
    const qty = Number(qtyText);
    if (!Number.isFinite(qty) || qty <= 0) return undefined;
    if (!priceText) {
        const applying = selectTier(provided, qty);
        return applying ? { qty, price: applying.price, linked: true } : undefined;
    }
    const price = Number(priceText);
    if (!Number.isFinite(price) || price < 0) return undefined;
    return { qty, price: eur(price) };
}

/** Tiers ascending by quantity, with their link when they have one; rows without a quantity or price are dropped. */
export function cleanTiers(tiers: ReadonlyArray<Partial<PriceTier> | null | undefined> | undefined): Array<PriceTier> {
    return (tiers ?? [])
        .filter((tier): tier is PriceTier => Boolean(tier) && typeof tier?.qty === "number" && tier.qty > 0 && amountOf(tier.price) !== undefined)
        .map((tier): PriceTier => ({ qty: tier.qty, price: tier.price, ...(tier.linked ? { linked: true } : {}) }))
        .sort((a, b) => a.qty - b.qty);
}

function amountOf(price: Measure | number | undefined): number | undefined {
    if (typeof price === "number") return price;
    return typeof price?.amount === "number" ? price.amount : undefined;
}

/** A set tier next to the tier of a provided price it is compared with. */
export interface TierComparison {
    /** The provided tier that applies at the set tier's quantity (`selectTier`). */
    tier: PriceTier;
    /** False when the provided price has no tier of that very quantity: the tier that applies there stands in. */
    exact: boolean;
    /** Signed and in percent, see `deviationPercent`. Absent without a price or with a provided price of zero. */
    deviationPercent?: number;
}

/** The deviation of one price from another, unrounded. Undefined without a price or against zero. */
function deviationOf(set: PriceTier, provided: PriceTier): number | undefined {
    const setPrice = amountOf(set.price);
    const providedPrice = amountOf(provided.price);
    if (setPrice === undefined || providedPrice === undefined || providedPrice === 0) return undefined;
    return (setPrice - providedPrice) / providedPrice * 100;
}

/**
 * The tier of a provided price a set tier is compared with: the one that applies at the set tier's
 * quantity, as a position of that quantity is priced (`selectTier`). So a table whose quantities
 * differ from the provider's is still compared. Undefined when the provided price has no tiers.
 */
export function compareTier(set: PriceTier, provided: ReadonlyArray<PriceTier> | undefined): TierComparison | undefined {
    const tier = selectTier(provided, set.qty);
    if (!tier) return undefined;
    const deviation = deviationOf(set, tier);
    return { tier, exact: tier.qty === set.qty, ...(deviation === undefined ? {} : { deviationPercent: round2(deviation) }) };
}

/**
 * How far the set tiers deviate from the tiers of a provided price, signed and in percent: negative
 * means the article is sold below that price (a loss), positive above it. Every set tier is compared
 * with the provided tier that applies at its quantity (`compareTier`), and the worst case counts:
 * the most negative deviation when there is one, else the largest positive. Undefined when one side
 * is empty or no pair has prices to compare.
 */
export function deviationPercent(set: ReadonlyArray<PriceTier> | undefined, provided: ReadonlyArray<PriceTier> | undefined): number | undefined {
    if (!set?.length || !provided?.length) return undefined;
    let worst: number | undefined;
    for (const tier of set) {
        const applying = selectTier(provided, tier.qty);
        const deviation = applying ? deviationOf(tier, applying) : undefined;
        if (deviation === undefined) continue;
        worst = worst === undefined ? deviation : worseDeviation(worst, deviation);
    }
    return worst === undefined ? undefined : round2(worst);
}

/** The deviation that matters more: a loss beats a margin, a larger loss a smaller one, a larger margin a smaller one. */
function worseDeviation(a: number, b: number): number {
    if (a < 0 || b < 0) return Math.min(a, b);
    return Math.max(a, b);
}
