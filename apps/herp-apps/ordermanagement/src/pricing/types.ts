/**
 * @file The pricing model's data shapes as they are stored in herp (see the app configuration:
 * config/fields/priceTable.field.yml, config/fields/providedPrices.field.yml,
 * config/fields/orderPositions/price.field.yml, config/entities/priceRule.entity.yml). Shared by
 * the server and the widgets.
 */

export interface Measure {
    amount: number;
    unit: string;
    baseAmount?: number;
}

export interface PriceTier {
    qty: number;
    price: Measure;
    /**
     * The tier follows a provided price (the entry the table's `sourceRef` names, else the first it
     * can link to): it sells at the provided tier that applies at its quantity. `price` is then the
     * price it had when it was linked or last saved, and counts only while that entry is gone.
     */
    linked?: boolean;
}

/**
 * Where an article's tiers come from. `product`: a variant without tiers of its own, priced by
 * its product's table (the resolution falls through by itself). `provided`: the table is linked to
 * an entry of the record's provided prices (`sourceRef`) and follows its tiers. `calculated` is the
 * name an older version gave a linked table. It is only kept and shown, never offered.
 */
export type PriceTableOrigin = "manual" | "product" | "provided" | "imported" | "calculated";

/**
 * An article's price table. A tier price is per ONE unit of the article (the article's `unit`:
 * piece, hour, m² …); the table names no unit of its own — a position's quantity is in the
 * article's unit, so the price is simply tier price × quantity.
 */
export interface PriceTable {
    /** The set tiers. A linked table keeps the tiers of its entry as they were when it was linked. */
    tiers?: Array<PriceTier>;
    origin?: PriceTableOrigin;
    /** With origin `provided`: the entry of the record's provided prices it follows, `<provider>:<key>`. */
    sourceRef?: string;
    note?: string;
    /**
     * The deviation an older version stored. Neither written nor read any more: the widgets compute
     * it from the provided prices (`tableDeviation`), and a save in the table's widget drops it.
     */
    deviationPercent?: number;
}

/** What a provider priced from: the level it found its source on, the source record, a label. */
export interface PriceBasis {
    /**
     * The level the price applies on. Without one an entry counts as the position's own.
     * `calculation` is the level an older provider wrote for its own record; it counts as the position's own too.
     */
    level?: "position" | "variant" | "product" | "calculation";
    ref?: string;
    label?: string;
    /** How an older provider stored the quantity mode; a provided price keeps it in `mode`. */
    mode?: "tiers" | "exact";
}

/**
 * One price another app provides for a record: an entry of the list field `providedPrices` at an
 * order or inquiry position, a variant or a product. This app only reads the entries. Each provider
 * writes its own (`provider` is its app hid) and keeps one entry per `key`.
 */
export interface ProvidedPrice {
    /** The stable item id the core gives the entry (`stableItemIds`). */
    _hid?: string;
    /** The app that writes the entry (its app hid). With `key` the identity of the entry. */
    provider: string;
    /** The provider's own key, so one provider can keep several entries (one per offer, contract …). */
    key: string;
    /** How the source is called in the price chooser. */
    label?: string;
    /** Per unit of the article, like the set tiers of a price table. */
    tiers?: Array<PriceTier>;
    mode?: "tiers" | "exact";
    basis?: PriceBasis;
    /** A record of the provider that "Open source" opens. */
    providerRef?: string;
    /** The provider's hash of what the tiers depend on; equal hash = nothing to recompute. */
    inputHash?: string;
    calculatedAt?: string;
    /** What the provider wants the user to know, for example why a tier is missing. */
    messages?: Array<string>;
    /** Customer hids: the entry applies to these customers only and ranks on their customer level. */
    customers?: Array<string>;
    /**
     * The condition of the entry: the filter of a price rule over the populated position (a JSON
     * string `{ fields }`, or parsed). Without one the entry prices every position it applies to.
     * With one it prices by itself only a position the filter matches; any other position can still
     * take it by choice. A condition no position meets makes the entry one for a choice only.
     */
    filter?: string | { fields?: Record<string, unknown> } | null;
}

/**
 * Where a position's list price comes from. In precedence order: the provided prices of the
 * position itself, the customer's tables and the customers' provided prices, then per article level
 * the set tiers before the provided prices of that level (variant, then product), manual last.
 */
export type PriceSource = "provided" | "customerVariantTable" | "customerProductTable" | "variantTable" | "productTable" | "manual";

/** The sources an older version froze. A frozen price keeps them and shows them; no resolution makes them again. */
export type LegacyPriceSource = "calculated" | "variantCalculated" | "productCalculated";

/** One price table level: the record it sits on and its table (undefined when the level has none). */
export interface TableLevel {
    source: PriceSource;
    /** Hid of the record carrying the table (product, variant or customerArticleInfo); for a provided price `<provider>:<key>`. */
    ref: string;
    table?: PriceTable;
    /** For a provided price: what the provider priced from. */
    basis?: PriceBasis;
    /** For a provided price: how the source is called. */
    label?: string;
    /** For a provided price: the provider's record behind it. */
    providerRef?: string;
    /** A provided price whose condition this position does not meet: a candidate, never chosen by itself. */
    byChoice?: boolean;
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
    /** For a provided price: what the provider priced from. */
    basis?: PriceBasis;
    /** For a provided price: how the source is called. */
    label?: string;
    /** For a provided price: the provider's record behind it, which "Open source" opens. */
    providerRef?: string;
    /** The table's tiers, so the widget can show where a price comes from. */
    tiers?: Array<PriceTier>;
    /** The source is taken by choice only: its condition does not match this position. */
    byChoice?: boolean;
}

export interface PriceDocument {
    /** A price frozen by an older version may hold a legacy source (see `LegacyPriceSource`). */
    source: PriceSource | LegacyPriceSource;
    sourceRef?: string;
    /** With a provided source: what the provider priced from. */
    basis?: PriceBasis;
    /** With a provided source: how the source was called when the price was frozen. */
    sourceLabel?: string;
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
    source?: PriceSource | LegacyPriceSource;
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
    /** The provided prices as the form holds them (they may be newer than the saved record). */
    providedPrices?: Array<ProvidedPrice> | null;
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

const CURRENCY_SIGNS: Readonly<Record<string, string>> = { EUR: "€", USD: "$", GBP: "£" };

/** How a currency is written next to an amount: its sign where it has one, else its code. Without a currency it is the euro. */
export function currencySign(unit: string | undefined): string {
    const code = unit || CURRENCY;
    return CURRENCY_SIGNS[code] ?? code;
}

/** Rounds like an invoice does: two decimals, half away from zero. */
export function round2(value: number): number {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Unit prices keep four decimals so per-piece prices of large tiers survive. */
export function round4(value: number): number {
    return Math.round((value + Number.EPSILON) * 10000) / 10000;
}
