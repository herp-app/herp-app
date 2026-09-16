/**
 * The price provider contract.
 *
 * ordermanagement works without any provider: price tables and rules are all it needs. A provider
 * is an app that computes tiers for an article or a position (the calculator, for one); the
 * configuration names it in the widget instances (`providerApp`, `providerPath`) and workflows.
 * ordermanagement never imports from a provider — it only knows this contract.
 */
import type { CalculatedBasis, CalculatedPrice, Measure, PriceTier } from "./types.js";
import { eur, round2 } from "./types.js";

export interface ProviderTarget {
    /** The record the price is for (an order position, a variant, a product), when it exists. */
    hid?: string;
    product?: string;
    variant?: string;
    customer?: string;
    variationValues?: Record<string, unknown>;
    specificationValues?: Record<string, unknown>;
    /**
     * The target record as the form currently holds it — unsaved changes included — so a provider
     * can read what it needs from it (the calculation the record names, say) before the record is
     * saved. Absent when the call does not come from a form.
     */
    record?: Record<string, unknown>;
}

export interface ProviderRequest {
    target: ProviderTarget;
    /** The quantities to price; without any, the provider's own tiers. */
    quantities?: Array<number>;
    /**
     * The provider's previous answer for this target (`providerRef` and `inputHash` of the stored
     * calculated price), so the provider can overwrite its own record instead of adding one, and
     * skip the computation when nothing changed.
     */
    existing?: { providerRef?: string; inputHash?: string };
    /**
     * The source the provider shall compute with (the `ref` of one of its `available` bases),
     * instead of the one it would pick itself. Without it the provider keeps a source the target's
     * frozen price pins (`price.manual` with source `calculated`), else picks most specific first.
     */
    calculation?: string;
    /** Only list the `available` bases for the target; nothing is computed or stored. */
    probe?: boolean;
}

/** What a provider computed from: the level it found its source on, the source record, a label. */
export type ProviderBasis = CalculatedBasis;

export interface ProviderTier {
    qty: number;
    /** Net unit price in EUR. */
    price: number;
}

export interface ProviderMessage {
    severity: "info" | "warning" | "error";
    text: string;
}

export interface ProviderResponse {
    /** Per unit of the target article (its `unit`), like a price table's tiers. */
    tiers: Array<ProviderTier>;
    providerRef?: string;
    provider: string;
    messages: Array<ProviderMessage>;
    inputHash?: string;
    basis?: ProviderBasis;
    /** True when `existing.inputHash` still holds: nothing was computed, the tiers are the stored ones. */
    unchanged?: boolean;
    /** Every source the provider could compute the target with, most specific first; `basis` is one of them. */
    available?: Array<ProviderBasis>;
}

/** How a widget instance names its provider; without one the calculated parts are not rendered. */
export interface ProviderConfiguration {
    providerApp?: string;
    providerPath?: string;
}

export interface Provider {
    app: string;
    path: string;
}

export const DEFAULT_PROVIDER_PATH = "/price-provider";

export function providerOf(configuration: ProviderConfiguration | undefined): Provider | undefined {
    const app = configuration?.providerApp?.trim();
    if (!app) return undefined;
    const path = configuration?.providerPath?.trim() || DEFAULT_PROVIDER_PATH;
    return { app, path: path.startsWith("/") ? path : `/${path}` };
}

/** The provider's answer as the `calculated` document stored on an article or a position. */
export function calculatedFromResponse(response: ProviderResponse, now = new Date()): CalculatedPrice {
    return {
        tiers: [...response.tiers].sort((a, b) => a.qty - b.qty).map((tier) => ({ qty: tier.qty, price: eur(tier.price) })),
        providerRef: response.providerRef,
        provider: response.provider,
        calculatedAt: now.toISOString(),
        inputHash: response.inputHash,
        basis: response.basis,
    };
}

function amountOf(price: Measure | number | undefined): number | undefined {
    if (typeof price === "number") return price;
    return typeof price?.amount === "number" ? price.amount : undefined;
}

/**
 * The largest relative deviation (percent) between the set tiers and the calculated ones, over
 * the quantities both carry. Undefined when they share no quantity or one side is empty.
 */
/**
 * How far the set tiers deviate from the calculated ones, signed: negative means the article is
 * sold below its calculation (a loss), positive above it. Over the shared quantities the worst
 * case counts — the most negative deviation when there is one, else the largest positive.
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
