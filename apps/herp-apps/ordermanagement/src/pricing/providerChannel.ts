import type { ProvidedPrice } from "./types.js";

/**
 * @file The price provider channel: the widget channel (herp-widget 1.7.0) through which the widget
 * of a price provider tells the price widget of the same form that it computes. A provider's widget
 * sets its entry `<provider app hid>:<key>` to `{ state: "computing" }` as soon as an input of its
 * own changes, and removes it when its new entry is in `providedPrices` (or when the widget
 * unmounts). While one provider computes, the price widget shows that it is busy and does not
 * resolve; when all are done it resolves once. So the price changes once and never first from a
 * stale entry. When a run fails, the provider sets `{ state: "failed" }` instead: its entry in
 * `providedPrices` is stale then, so the price leaves it out and warns. A provider that does not use
 * the channel changes nothing. Pure: no React here.
 */

/** The namespace of the channel. */
export const PRICE_PROVIDER_CHANNEL = "ordermanagement.price";

/** An entry of the channel, under `<provider app hid>:<key>`. */
export interface PriceProviderState {
    state: "computing" | "failed";
}

/** The channel entries in the given state, sorted. */
function providersIn(entries: Readonly<Record<string, unknown>>, state: PriceProviderState["state"]): Array<string> {
    return Object.entries(entries)
        .filter(([, entry]) => typeof entry === "object" && entry !== null && (entry as { state?: unknown }).state === state)
        .map(([key]) => key)
        .sort();
}

/** The providers that compute now, sorted and joined: "" when none does. */
export function computingProviders(entries: Readonly<Record<string, unknown>>): string {
    return providersIn(entries, "computing").join(",");
}

/** The providers whose last run failed, sorted, as `<provider app hid>:<key>`. */
export function failedProviders(entries: Readonly<Record<string, unknown>>): Array<string> {
    return providersIn(entries, "failed");
}

/**
 * The provided prices without the entries of failed providers: those are stale. The list itself
 * comes back when no entry is left out, and a missing list (undefined, null) stays missing.
 */
export function withoutFailed<L extends ReadonlyArray<ProvidedPrice> | null | undefined>(list: L, failed: ReadonlyArray<string>): L {
    if (!list || failed.length === 0) return list;
    const kept = list.filter((entry) => !failed.includes(`${entry.provider}:${entry.key}`));
    return (kept.length === list.length ? list : kept) as L;
}

/** What the live price does now: nothing, wait for the providers, or resolve. */
export type LiveStep = "idle" | "wait" | "resolve";

/**
 * The live price follows quantity, article, document and provided prices (`liveKey`). It resolves
 * when they moved since the last resolution, but not while a provider computes: then it waits.
 */
export function liveStep(p: { hasArticle: boolean; hasQty: boolean; computing: string; liveKey: string; lastLiveKey: string | null }): LiveStep {
    if (!p.hasArticle || !p.hasQty || p.lastLiveKey === p.liveKey) return "idle";
    return p.computing ? "wait" : "resolve";
}
