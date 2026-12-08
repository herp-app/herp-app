import { createHash } from "node:crypto";
import { stableStringify } from "herp-types/utils";
import type { PriceChoice, PriceRule } from "./types.js";

/**
 * @file The context hash of a resolution: what a frozen price depends on. Equal hash = nothing to
 * write.
 */

export interface HashInput {
    variant?: string;
    product?: string;
    customer?: string;
    qty: number;
    /** Document date as YYYY-MM-DD. */
    documentDate: string;
    /** The applicable rules' identity and revision — a rule edit re-prices. */
    rules: ReadonlyArray<Pick<PriceRule, "_hid" | "updatedAt">>;
    choice?: PriceChoice;
    /**
     * The identity of the provided prices of this very position: provider, key and input hash (else
     * the tiers) of every entry that is offered. Unlike the article tables they belong to the
     * position: a new computation is a new price, so it is part of what the resolution depends on.
     */
    provided?: string | null;
    /** The provided prices with a condition that this position meets, by `<provider>:<key>`; empty without any. */
    conditional?: string | null;
}

/**
 * What a resolution depends on. Deliberately NOT the price tables' content, nor the provided prices
 * of the article: an edit there changes later positions only, the frozen ones keep their price (the
 * history lives in the versions). The provided prices of the position itself ARE part of it, and so
 * is which provided prices with a condition the position meets: a position that starts or stops
 * meeting one (a changed category) is priced again.
 */
export function contextHash(input: HashInput): string {
    const normalized = {
        variant: input.variant ?? null,
        product: input.product ?? null,
        customer: input.customer ?? null,
        qty: input.qty,
        documentDate: input.documentDate,
        // The key keeps the name of the older field, so a position frozen before keeps its hash.
        calculated: input.provided ?? null,
        rules: [...input.rules].map((rule) => ({ hid: rule._hid, updatedAt: rule.updatedAt ?? null })).sort((a, b) => a.hid.localeCompare(b.hid)),
        // Only where a condition is met: a position without any keeps the hash it was frozen with.
        ...(input.conditional ? { conditional: input.conditional } : {}),
        choice: input.choice
            ? {
                source: input.choice.source ?? null,
                sourceRef: input.choice.sourceRef ?? null,
                optionalRules: [...(input.choice.optionalRules ?? [])].sort(),
                manualUnitPrice: input.choice.manualUnitPrice ?? null,
            }
            : null,
    };
    return createHash("sha1").update(stableStringify(normalized)).digest("hex");
}
