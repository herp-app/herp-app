/**
 * The pricing model's data shapes as they are stored in herp (see the his configuration:
 * masterdata/fields/priceTable.field.yml, ordermanagement/fields/orderPositions/price.field.yml,
 * ordermanagement/entities/priceRule.entity.yml). Shared by the server and the widgets.
 */

export interface Measure {
    amount: number;
    unit: string;
    baseAmount?: number;
}

export interface PriceTier {
    qty: number;
    price: Measure;
}

/**
 * Where an article's tiers come from. `product`: a variant without tiers of its own, priced by
 * its product's table (the resolution falls through by itself); `calculated` also means "linked".
 */
export type PriceTableOrigin = "manual" | "product" | "calculated" | "imported";

/**
 * An article's price table. A tier price is per ONE unit of the article (the article's `unit`:
 * piece, hour, m² …); the table names no unit of its own — a position's quantity is in the
 * article's unit, so the price is simply tier price × quantity.
 */
export interface PriceTable {
    /** The set tiers. Empty: the article is priced by `calculated` (see `effectiveTiers`). */
    tiers?: Array<PriceTier>;
    /** `calculated` also means "linked": the set tiers follow the calculated ones on every run. */
    origin?: PriceTableOrigin;
    note?: string;
    /**
     * The provider source (`ref` of one of its available bases) the article is computed with —
     * chosen in the editor; empty lets the provider pick. The article's counterpart of the pin a
     * position's frozen price holds. Providers keep it on their own runs.
     */
    sourceRef?: string;
    /** What a provider computed for this article, next to the set tiers. */
    calculated?: CalculatedPrice;
    /** Largest relative deviation between set and calculated tiers, in percent. */
    deviationPercent?: number;
}

/**
 * Tiers a price provider computed for one article or position — the generic slot any provider
 * (the calculator app, for one) fills: at `priceTable.calculated` of an article and as
 * `calculatedPrice` of a position, where it is the most specific price source.
 */
export interface CalculatedPrice {
    /** Per unit of the article, like the set tiers. */
    tiers?: Array<PriceTier>;
    /** The provider's own record of the computation (a calculation result, say). */
    providerRef?: string;
    /** The app that computed the tiers. */
    provider?: string;
    calculatedAt?: string;
    /** The provider's hash of what the tiers depend on; equal hash = nothing to recompute. */
    inputHash?: string;
    /** What the provider computed from: the level it found its source on, the source record, a label. */
    basis?: CalculatedBasis;
}

/** What a provider computed from: the level it found its source on, the source record, a label. */
export interface CalculatedBasis {
    level: "position" | "variant" | "product" | "calculation";
    ref: string;
    label?: string;
    mode?: "tiers" | "exact";
}

/**
 * Where a position's list price comes from. In precedence order: the provider's computation for
 * the position when its basis is the position's own calculation, the customer's tables, then per
 * article level the set tiers before the level's calculation — the variant's table, the variant's
 * calculation (computed for the position, else the one stored at the variant), the product's
 * table, the product's calculation.
 */
export type PriceSource = "calculated" | "customerVariantTable" | "customerProductTable" | "variantTable" | "variantCalculated" | "productTable" | "productCalculated" | "manual";

export const TABLE_SOURCES: ReadonlyArray<PriceSource> = ["calculated", "customerVariantTable", "customerProductTable", "variantTable", "variantCalculated", "productTable", "productCalculated"];

/** One price table level: the record it sits on and its table (undefined when the level has none). */
export interface TableLevel {
    source: PriceSource;
    /** Hid of the record carrying the table (product, variant or customerArticleInfo); for a computed price the calculation it was computed with. */
    ref: string;
    table?: PriceTable;
    /** For a provider's computation: what it computed from. */
    basis?: CalculatedBasis;
}

export type RuleOperation = "percent" | "amount" | "fixedPrice";
export type RuleMode = "automatic" | "optional";

export interface PriceRule {
    _hid: string;
    label: string;
    category?: string;
    active?: boolean;
    priority?: number;
    stop?: boolean;
    /** The stored filter (JSON string of `{ _hid, fields }` or the parsed object). */
    filter?: string | { fields?: Record<string, unknown> } | null;
    operation: RuleOperation;
    value: number;
    mode?: RuleMode;
    allowPromotions?: boolean;
    validFrom?: string | null;
    validTo?: string | null;
    updatedAt?: string;
}

export interface RuleApplied {
    rule: string;
    label: string;
    operation: RuleOperation;
    value: number;
    amount: Measure;
}

/** A price source the widget can offer: a table level with the tier the quantity selects. */
export interface PriceCandidate {
    source: PriceSource;
    sourceRef: string;
    tierQty?: number;
    listUnitPrice?: number;
    /** Why the candidate is not the chosen one, when it is not. */
    reason?: string;
    /** For a provider's computation: what it computed from (its level and calculation). */
    basis?: CalculatedBasis;
    /** The table's tiers, so the widget can show where a price comes from. */
    tiers?: Array<PriceTier>;
}

export interface PriceDocument {
    source: PriceSource;
    sourceRef?: string;
    /** With a calculated source: what the provider computed from (its level and calculation). */
    basis?: CalculatedBasis;
    tierQty?: number;
    listUnitPrice: Measure;
    rulesApplied: Array<RuleApplied>;
    unitPrice: Measure;
    totalPrice: Measure;
    manual: boolean;
    note?: string;
    contextHash: string;
    resolvedAt: string;
}

export type TaxScheme = "domestic" | "euB2b" | "euB2c" | "thirdCountry";

export interface TaxRate {
    _hid: string;
    /** Absent on a row that applies to every class (EU business, third country). */
    taxClass?: string | null;
    taxScheme: TaxScheme;
    validFrom: string;
    rate: number;
    taxKey?: string;
}

export interface TaxDocument {
    taxClass?: string;
    taxScheme: TaxScheme;
    rate: number;
    taxKey?: string;
    amount: Measure;
}

/** What the user picked in the widget; absent = automatic resolution. */
export interface PriceChoice {
    source?: PriceSource;
    sourceRef?: string;
    /** Hids of optional rules to apply on top of the automatic ones. */
    optionalRules?: Array<string>;
    /** With `source: manual`: the unit price the user typed. */
    manualUnitPrice?: number;
    note?: string;
}

/** The inline shape the widget sends for a position that is not saved yet. */
export interface InlinePosition {
    order?: string;
    /** An inquiry position names its inquiry instead of an order. */
    inquiry?: string;
    variant?: string;
    product?: string;
    qty?: number | Measure;
    /** The provider's tiers as the form holds them (written by "Calculate" before the save). */
    calculatedPrice?: CalculatedPrice | null;
}

export interface ResolveRequest {
    positionHid?: string;
    position?: InlinePosition;
    choice?: PriceChoice;
    /** Drop an existing manual choice and resolve from scratch. */
    force?: boolean;
}

export interface ResolveResult {
    changed: boolean;
    price: PriceDocument | null;
    tax: TaxDocument | null;
    candidates: Array<PriceCandidate>;
    /** Optional rules the context allows; the widget offers them. */
    offers: Array<Pick<PriceRule, "_hid" | "label" | "operation" | "value">>;
    /** Numbers for the legacy `unitPrice` / `totalPrice` fields. */
    unitPrice: number | null;
    totalPrice: number | null;
    /** Why nothing could be resolved (no table, no variant …). */
    reason?: string;
}

export const CURRENCY = "EUR";

export function eur(amount: number): Measure {
    return { amount, unit: CURRENCY };
}

/** Rounds like an invoice does: two decimals, half away from zero. */
export function round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Unit prices keep four decimals so per-piece prices of large tiers survive. */
export function round4(value: number): number {
    return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
