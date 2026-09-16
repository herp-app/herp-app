import { createHash } from "node:crypto";
import { stableStringify } from "herp-types/utils";
import type { PriceChoice, PriceRule } from "./types.js";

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
     * The identity of the price a provider computed for this very position (its input hash, else
     * its tiers). Unlike the article tables it belongs to the position: a new computation is a
     * new price, so it is part of what the resolution depends on.
     */
    calculated?: string | null;
}

/**
 * What a resolution depends on. Deliberately NOT the price tables' content: a table edit changes
 * later positions only, the frozen ones keep their price (the history lives in the versions).
 * The position's own computed price IS part of it. Equal hash = nothing to write.
 */
export function contextHash(input: HashInput): string {
    const normalized = {
        variant: input.variant ?? null,
        product: input.product ?? null,
        customer: input.customer ?? null,
        qty: input.qty,
        documentDate: input.documentDate,
        calculated: input.calculated ?? null,
        rules: [...input.rules].map((rule) => ({ hid: rule._hid, updatedAt: rule.updatedAt ?? null })).sort((a, b) => a.hid.localeCompare(b.hid)),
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
